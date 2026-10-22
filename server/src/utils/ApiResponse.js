export class ApiResponse {
  constructor(statusCode, data, message = 'Success', meta = undefined) {
    this.statusCode = statusCode;
    this.data = data;
    this.message = message;
    this.success = statusCode < 400;
    if (meta !== undefined) {
      this.meta = meta;
    }
  }

  send(res) {
    const payload = {
      success: this.success,
      message: this.message,
      data: this.data,
    };
    if (this.meta !== undefined) {
      payload.meta = this.meta;
    }
    return res.status(this.statusCode).json(payload);
  }
}

export default ApiResponse;
