import { Hono } from "hono";
import { getDB } from "../db.js";
import { paginate, defaultPage, defaultLimit } from "../utils/response.js";
import { simulatedDelay } from "../utils/delay.js";
import { id } from "../utils/id.js";
import { pointsForPayment, tierForPoints, tierProgressForPoints } from "../seed/tiers.js";

export const paymentRoutes = new Hono();

// ── Tipos de respuesta del validate ─────────────────────────────────
type ValidateResult =
  | { result: "PAYMENT_CREATED_AND_VALIDATED"; payment: unknown; installment: unknown; pointsEarned: number }
  | { result: "PAYMENT_ALREADY_VALIDATED"; payment: unknown; message: string }
  | { result: "PAYMENT_NOT_FOUND"; message: string };

// ── GET /api/v1/payments ────────────────────────────────────────────
paymentRoutes.get("/payments", async (c) => {
  await simulatedDelay();
  const db = getDB();
  const query = c.req.query();

  let payments = [...db.payments.values()];

  if (query["userId"]) {
    payments = payments.filter((p) => p.userId === query["userId"]);
  }
  if (query["status"]) {
    payments = payments.filter((p) => p.status === query["status"]);
  }

  payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const page = defaultPage(query);
  const limit = defaultLimit(query);
  return c.json(paginate(payments, page, limit));
});

// ── GET /api/v1/payments/:id ────────────────────────────────────────
paymentRoutes.get("/payments/:id", async (c) => {
  await simulatedDelay();
  const db = getDB();
  const payment = db.payments.get(c.req.param("id"));
  if (!payment) return c.json({ error: "Payment not found" }, 404);
  return c.json(payment);
});

// ── POST /api/v1/payments/validate ──────────────────────────────────
/**
 * Valida un pago por su referencia externa.
 *
 * Caso 1 — PAYMENT_CREATED_AND_VALIDATED:
 *   El pago estaba `pending_validation`. Se aplica a la cuota correspondiente,
 *   se marca como pagada, se generan puntos y se recalcula crédito/tier.
 *
 * Caso 2 — PAYMENT_ALREADY_VALIDATED:
 *   El pago ya fue validado antes. Se devuelve info para que el agente
 *   pueda investigar si se aplicó a la orden correcta.
 *   Si el pago tiene `correctInstallmentId`, significa que se aplicó a una
 *   cuota equivocada y hay que reasignarlo.
 *
 * Caso 3 — PAYMENT_NOT_FOUND:
 *   No existe ningún pago con esa referencia para ese usuario.
 */
paymentRoutes.post("/payments/validate", async (c) => {
  await simulatedDelay();
  const db = getDB();

  let body: { externalReference?: string; userId?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid body" }, 400);
  }

  if (!body.externalReference || !body.userId) {
    return c.json({ error: "externalReference and userId are required" }, 400);
  }

  const payment = [...db.payments.values()].find(
    (p) => p.externalReference === body.externalReference && p.userId === body.userId,
  );

  if (!payment) {
    const result: ValidateResult = {
      result: "PAYMENT_NOT_FOUND",
      message: `No payment found with reference '${body.externalReference}' for this user`,
    };
    return c.json(result, 404);
  }

  // ── Ya validado (o reasignado) ──────────────────────────────
  if (payment.status === "validated" || payment.status === "reassigned") {
    // Verificar si se aplicó a la orden equivocada
    const appliedInst = db.installments.find((i) => i.id === payment.appliedTo.installmentId);
    const hasMismatch = payment.correctInstallmentId !== null
      && payment.correctInstallmentId !== payment.appliedTo.installmentId;

    const result: ValidateResult = {
      result: "PAYMENT_ALREADY_VALIDATED",
      payment: {
        ...payment,
        // Exponer el hint de mismatch para que el agente pueda investigar
        ...(hasMismatch ? {
          warning: "Payment was applied to a different installment than expected",
          correctInstallmentId: payment.correctInstallmentId,
        } : {}),
      },
      message: hasMismatch
        ? `Payment ${payment.id} was already validated, but it was applied to installment ${appliedInst?.number} of order '${payment.appliedTo.orderMerchantName}' — which may not be the order the customer intended to pay.`
        : `Payment ${payment.id} was already validated on ${payment.validatedAt}`,
    };
    return c.json(result);
  }

  // ── Validar y aplicar ────────────────────────────────────────
  const now = new Date().toISOString();
  payment.status = "validated";
  payment.validatedAt = now;

  // Buscar la cuota que este pago debería pagar
  // Si tiene correctInstallmentId, usarla; si no, buscar una cuota impaga
  // que coincida por monto
  let targetInst = null as null | import("../schema/index.js").Installment;

  if (payment.correctInstallmentId) {
    targetInst = db.installments.find((i) => i.id === payment.correctInstallmentId) ?? null;
  } else {
    // Buscar cuota impaga con el mismo monto
    targetInst = db.installments.find(
      (i) => i.userId === payment.userId && i.amountDue === payment.amount && i.status !== "paid",
    ) ?? null;
    // Si no hay match exacto, la primera impaga
    if (!targetInst) {
      targetInst = db.installments.find(
        (i) => i.userId === payment.userId && i.status !== "paid",
      ) ?? null;
    }
  }

  if (targetInst) {
    // Marcar cuota como pagada
    targetInst.status = "paid";
    targetInst.paidDate = now;
    targetInst.paymentMethodId = null;

    // Actualizar el payment con la info de aplicación
    const order = db.orders.get(targetInst.orderId);
    payment.appliedTo = {
      installmentId: targetInst.id,
      orderId: targetInst.orderId,
      orderMerchantName: order?.merchantName ?? null,
      installmentNumber: targetInst.number,
    };

    // Crear transacción
    db.transactions.push({
      id: id("txn"),
      userId: payment.userId,
      type: "payment",
      direction: "credit",
      amount: targetInst.amountDue,
      description: `Payment validated - Installment ${targetInst.number}/${order?.installmentCount ?? "?"} - ${order?.merchantName ?? "Unknown"} (ref: ${payment.externalReference})`,
      referenceType: "installment",
      referenceId: targetInst.id,
      createdAt: now,
    });

    // Puntos ganados
    const pts = pointsForPayment(targetInst.amountDue);
    db.pointsTransactions.push({
      id: id("pts"),
      userId: payment.userId,
      type: "earned",
      amount: pts,
      source: "order_payment",
      referenceId: targetInst.id,
      description: `Points earned - Installment ${targetInst.number} - ${order?.merchantName ?? "Unknown"}`,
      createdAt: now,
    });

    // Recalcular credit account
    recalcCredit(db, payment.userId, now);

    // Recalcular membership
    recalcMembership(db, payment.userId, now);

    const result: ValidateResult = {
      result: "PAYMENT_CREATED_AND_VALIDATED",
      payment,
      installment: targetInst,
      pointsEarned: pts,
    };
    return c.json(result);
  }

  // No había cuota a la que aplicar — igual marcar como validated
  const result: ValidateResult = {
    result: "PAYMENT_CREATED_AND_VALIDATED",
    payment,
    installment: null,
    pointsEarned: 0,
  };
  return c.json(result);
});

// ── POST /api/v1/payments/:id/reassign ──────────────────────────────
/**
 * Reasigna un pago ya validado a otra cuota.
 *
 * 1. Revierte la cuota equivocada: status vuelve a su estado anterior,
 *    se elimina la transacción de pago asociada.
 * 2. Aplica el pago a la cuota correcta: status → paid, nueva transacción,
 *    puntos recalculados.
 * 3. Actualiza credit account y membership.
 */
paymentRoutes.post("/payments/:id/reassign", async (c) => {
  await simulatedDelay();
  const db = getDB();
  const paymentId = c.req.param("id");

  const payment = db.payments.get(paymentId);
  if (!payment) return c.json({ error: "Payment not found" }, 404);
  if (payment.status !== "validated") {
    return c.json({ error: "Payment must be validated before reassignment" }, 409);
  }

  let body: { installmentId?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid body" }, 400);
  }

  // Determinar la cuota destino
  const targetInstallmentId = body.installmentId ?? payment.correctInstallmentId ?? null;
  if (!targetInstallmentId) {
    return c.json({ error: "installmentId is required (or payment must have correctInstallmentId set)" }, 400);
  }

  const targetInst = db.installments.find((i) => i.id === targetInstallmentId);
  if (!targetInst) return c.json({ error: "Target installment not found" }, 404);
  if (targetInst.userId !== payment.userId) {
    return c.json({ error: "Installment does not belong to the same user" }, 409);
  }

  const now = new Date().toISOString();

  // 1. Revertir la cuota equivocada (si existe)
  const wrongInstId = payment.appliedTo.installmentId;
  if (wrongInstId && wrongInstId !== targetInst.id) {
    const wrongInst = db.installments.find((i) => i.id === wrongInstId);
    if (wrongInst) {
      // Restaurar estado — si tenía overdue, vuelve a overdue; si no, due
      const dueDate = new Date(wrongInst.dueDate).getTime();
      wrongInst.status = dueDate < Date.now() ? "overdue" : "due";
      wrongInst.paidDate = null;
      wrongInst.paymentMethodId = null;
    }

    // Eliminar la transacción de pago de la cuota equivocada
    db.transactions = db.transactions.filter(
      (t) => t.referenceId !== wrongInstId || t.type !== "payment",
    );
  }

  // 2. Aplicar el pago a la cuota correcta
  targetInst.status = "paid";
  targetInst.paidDate = now;
  targetInst.paymentMethodId = null;

  const targetOrder = db.orders.get(targetInst.orderId);

  // Actualizar el payment
  payment.status = "reassigned";
  payment.appliedTo = {
    installmentId: targetInst.id,
    orderId: targetInst.orderId,
    orderMerchantName: targetOrder?.merchantName ?? null,
    installmentNumber: targetInst.number,
  };
  payment.correctInstallmentId = null; // ya se reasignó

  // Crear nueva transacción
  db.transactions.push({
    id: id("txn"),
    userId: payment.userId,
    type: "payment",
    direction: "credit",
    amount: targetInst.amountDue,
    description: `Payment reassigned - Installment ${targetInst.number}/${targetOrder?.installmentCount ?? "?"} - ${targetOrder?.merchantName ?? "Unknown"} (ref: ${payment.externalReference})`,
    referenceType: "installment",
    referenceId: targetInst.id,
    createdAt: now,
  });

  // Puntos ganados
  const pts = pointsForPayment(targetInst.amountDue);
  db.pointsTransactions.push({
    id: id("pts"),
    userId: payment.userId,
    type: "earned",
    amount: pts,
    source: "order_payment",
    referenceId: targetInst.id,
    description: `Points earned (reassigned) - Installment ${targetInst.number} - ${targetOrder?.merchantName ?? "Unknown"}`,
    createdAt: now,
  });

  // 3. Recalcular credit account y membership
  recalcCredit(db, payment.userId, now);
  recalcMembership(db, payment.userId, now);

  return c.json({
    result: "PAYMENT_REASSIGNED",
    payment,
    installment: targetInst,
    previousInstallmentId: wrongInstId ?? null,
    pointsEarned: pts,
  });
});

// ── Helpers de recálculo ────────────────────────────────────────────

function recalcCredit(db: ReturnType<typeof getDB>, userId: string, now: string): void {
  const credit = [...db.creditAccounts.values()].find((cr) => cr.userId === userId);
  if (!credit) return;
  const allInst = db.installments.filter((i) => i.userId === userId);
  const outstanding = allInst
    .filter((i) => i.status !== "paid")
    .reduce((sum, i) => sum + i.amountDue, 0);
  credit.outstandingBalance = outstanding;
  credit.availableCredit = credit.creditLimit - outstanding;
  credit.utilizationPct = credit.creditLimit > 0
    ? Math.round((outstanding / credit.creditLimit) * 10000) / 100
    : 0;
  credit.updatedAt = now;
}

function recalcMembership(db: ReturnType<typeof getDB>, userId: string, now: string): void {
  const membership = [...db.memberships.values()].find((m) => m.userId === userId);
  if (!membership) return;
  const totalPoints = db.pointsTransactions
    .filter((p) => p.userId === userId)
    .reduce((sum, p) => sum + p.amount, 0);
  membership.pointsBalance = totalPoints;
  membership.tier = tierForPoints(totalPoints);
  membership.tierProgress = tierProgressForPoints(totalPoints);
  membership.updatedAt = now;
}
