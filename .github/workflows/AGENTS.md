# CI

- Every PR and main push runs the four workspace check phases, a credential scan,
  and a build of `platform/web` that is then opened in a real browser. Its
  screenshots are kept as an artifact of the run.
  `just check` runs the same application checks locally.
- Tea is vendored source. CI needs no private repository credentials.
- When all jobs of a main push pass, `release` publishes that tested build. It is
  the only job that may write to the repository, and it runs no repository code.
- Other jobs have read-only repository access. Never run untrusted pull-request
  code with production credentials or use `pull_request_target` for builds.
