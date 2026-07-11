FROM golang:1.25-alpine AS build

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/worker ./cmd/worker

FROM alpine:3.22

RUN apk add --no-cache git \
    && addgroup -S app \
    && adduser -S app -G app \
    && mkdir -p /data/prompt-git \
    && chown -R app:app /data

USER app
WORKDIR /app

COPY --from=build /out/api /app/api
COPY --from=build /out/worker /app/worker

ENV PORT=8080
ENV PROMPT_GIT_REPO_PATH=/data/prompt-git
EXPOSE 8080

ENTRYPOINT ["/app/api"]
