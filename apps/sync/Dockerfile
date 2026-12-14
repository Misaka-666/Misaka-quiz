FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go test ./... && CGO_ENABLED=0 go build -trimpath -o /sync .
RUN mkdir /data && chown 65532:65532 /data
FROM scratch
COPY --from=build /sync /sync
COPY --from=build --chown=65532:65532 /data /data
USER 65532:65532
ENV SYNC_LISTEN=:8787 SYNC_DATA=/data
ENTRYPOINT ["/sync"]
