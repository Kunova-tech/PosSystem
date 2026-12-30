package com.aiosnova.possystem.payment;

public record PaymentCashier(String id, String name) {
    public static final PaymentCashier DEMO = new PaymentCashier("demo", "Demo User");

    public PaymentCashier {
        if (id == null || id.isBlank() || id.length() > 100
                || name == null || name.isBlank() || name.length() > 150) {
            throw new IllegalArgumentException("Invalid cashier identity.");
        }
    }
}
