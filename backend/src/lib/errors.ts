export class HttpError extends Error {
  public readonly statusCode: number;

  public constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, message);
}

export function unauthorized(message = 'Authentication required.'): HttpError {
  return new HttpError(401, message);
}

export function forbidden(message = 'You do not have permission to perform this action.'): HttpError {
  return new HttpError(403, message);
}

export function notFound(message = 'Resource not found.'): HttpError {
  return new HttpError(404, message);
}

export function conflict(message: string): HttpError {
  return new HttpError(409, message);
}

export function payloadTooLarge(message: string): HttpError {
  return new HttpError(413, message);
}

export const HTTP_STATUS_NAMES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

export function statusName(statusCode: number): string {
  return HTTP_STATUS_NAMES[statusCode] ?? 'Error';
}
