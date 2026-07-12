package worker

import (
	"context"
	"fmt"

	"google.golang.org/api/idtoken"
)

// NewGoogleTokenVerifier validates OIDC tokens against Google's public certs
// (no credentials needed) and extracts the verified signer email — the check
// the push endpoint uses to accept only Cloud Tasks' service account.
func NewGoogleTokenVerifier(ctx context.Context) (TokenVerifier, error) {
	validator, err := idtoken.NewValidator(ctx)
	if err != nil {
		return nil, fmt.Errorf("worker: create idtoken validator: %w", err)
	}
	return TokenVerifierFunc(func(ctx context.Context, token string, audience string) (string, error) {
		payload, err := validator.Validate(ctx, token, audience)
		if err != nil {
			return "", err
		}
		email, _ := payload.Claims["email"].(string)
		if email == "" {
			return "", fmt.Errorf("token has no email claim")
		}
		if verified, ok := payload.Claims["email_verified"].(bool); ok && !verified {
			return "", fmt.Errorf("token email is not verified")
		}
		return email, nil
	}), nil
}
