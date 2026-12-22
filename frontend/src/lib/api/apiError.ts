interface ApiErrorOptions {
  status: number;
  message: string;
  detail?: string;
  path: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: string;
  readonly path: string;

  constructor({ status, message, detail, path }: ApiErrorOptions) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.path = path;
  }
}

export class ApiNetworkError extends Error {
  readonly path: string;

  constructor(
    path: string,
    message = "Unable to reach the server. Check your connection and try again.",
  ) {
    super(message);
    this.name = "ApiNetworkError";
    this.path = path;
  }
}

export class ApiContractError extends Error {
  readonly path: string;

  constructor(message: string, path: string) {
    super(message);
    this.name = "ApiContractError";
    this.path = path;
  }
}
