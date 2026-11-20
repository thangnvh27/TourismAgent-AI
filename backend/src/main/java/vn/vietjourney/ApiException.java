package vn.vietjourney;

final class ApiException extends RuntimeException {
    final int status;
    final String code;
    final boolean uncertain;

    ApiException(int status, String code, String message) {
        this(status, code, message, false);
    }

    ApiException(int status, String code, String message, boolean uncertain) {
        super(message);
        this.status = status;
        this.code = code;
        this.uncertain = uncertain;
    }
}
