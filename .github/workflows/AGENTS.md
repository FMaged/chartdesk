# CI

- Every PR and main push runs the four workspace check phases and a credential
  scan. `just check` runs the same application checks locally.
- Tea is vendored source. CI needs no private repository credentials.
- Actions have read-only repository access. Never run untrusted pull-request
  code with production credentials or use `pull_request_target` for builds.
