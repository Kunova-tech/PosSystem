package com.aiosnova.possystem.payment;

import com.fasterxml.jackson.annotation.JsonCreator;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;

public final class PaymentModels {
    private PaymentModels() {}

    public enum SessionStatus { OPEN, CLOSED }
    public enum MethodType {
        CASH, CARD, QR, OTHER;

        @JsonCreator
        public static MethodType fromJson(String value) {
            return valueOf(value);
        }
    }

    public record TableSession(String id, Long catalogId, Long tableId, SessionStatus status,
                               Instant openedAt, Instant closedAt, int version) {
        public TableSession {
            Objects.requireNonNull(status);
            Objects.requireNonNull(openedAt);
            if (version < 0 || (status == SessionStatus.OPEN) != (closedAt == null)
                    || (closedAt != null && closedAt.isBefore(openedAt))) {
                throw new IllegalArgumentException("Invalid table session lifetime or version.");
            }
        }
    }

    public record PaymentMethod(Long id, Long catalogId, String name, MethodType methodType,
                                int displayOrder, boolean active, Instant createdAt, Instant updatedAt) {
        public PaymentMethod {
            Objects.requireNonNull(methodType);
            name = name.strip();
            if (name.isEmpty() || name.length() > 100 || displayOrder < 1) {
                throw new IllegalArgumentException("Invalid payment method name or position.");
            }
        }
    }

    public record ReceiptDailySequence(Long catalogId, LocalDate receiptDate, int lastSequence) {
        public ReceiptDailySequence {
            Objects.requireNonNull(receiptDate);
            if (lastSequence < 0 || lastSequence > 9999) {
                throw new IllegalArgumentException("Receipt sequence outside daily range.");
            }
        }
    }

    public record PaymentTender(Long id, Long catalogId, String paymentId, Long paymentMethodId,
                                String methodName, MethodType methodType, BigDecimal appliedAmount,
                                BigDecimal receivedAmount, int displayOrder, Instant createdAt) {
        public PaymentTender {
            Objects.requireNonNull(methodType);
            appliedAmount = money(appliedAmount);
            receivedAmount = money(receivedAmount);
            if (displayOrder < 1 || appliedAmount.signum() <= 0 || receivedAmount.compareTo(appliedAmount) < 0
                    || (methodType != MethodType.CASH && receivedAmount.compareTo(appliedAmount) != 0)) {
                throw new IllegalArgumentException("Only cash may include change. Applied amount must be positive.");
            }
        }

        public BigDecimal changeAmount() {
            return receivedAmount.subtract(appliedAmount);
        }
    }

    // A completed receipt contains every tender in display order, including repeated methods.
    public record ReceiptProfile(String address, String phone, String email, String logo,
                                 String ssmRegistrationNo, String oldRegistrationNo, String sstRegistrationNo) {}

    public record Payment(String id, Long catalogId, String sessionId, String requestKey, String requestFingerprint,
                          String receiptNumber, BigDecimal totalAmount, String tableName, String merchantName,
                          ReceiptProfile profile, String cashierId, String cashierName, String zeroAmountReason, Instant paidAt,
                          List<PaymentTender> tenders) {
        public Payment {
            Objects.requireNonNull(id);
            Objects.requireNonNull(catalogId);
            Objects.requireNonNull(sessionId);
            Objects.requireNonNull(paidAt);
            if (requestKey == null || requestKey.isBlank() || requestFingerprint == null
                    || requestFingerprint.length() != 64 || !receiptNumber.matches("R[0-9]{12}")) {
                throw new IllegalArgumentException("Invalid payment request or receipt identifier.");
            }
            totalAmount = money(totalAmount);
            tenders = List.copyOf(tenders);
            if (totalAmount.signum() == 0) {
                if (zeroAmountReason == null || zeroAmountReason.isBlank() || !tenders.isEmpty()) {
                    throw new IllegalArgumentException("Zero total requires a reason and no tenders.");
                }
            } else if (zeroAmountReason != null || totalAmount.signum() < 0) {
                throw new IllegalArgumentException("Invalid payment total or reason.");
            }
            BigDecimal applied = BigDecimal.ZERO;
            int previous = 0;
            for (PaymentTender tender : tenders) {
                if (!catalogId.equals(tender.catalogId()) || !id.equals(tender.paymentId())) {
                    throw new IllegalArgumentException("Tender belongs to another catalog or payment.");
                }
                if (tender.displayOrder() <= previous) {
                    throw new IllegalArgumentException("Tender positions must be unique and increasing.");
                }
                previous = tender.displayOrder();
                applied = applied.add(tender.appliedAmount());
                if (tender.changeAmount().signum() > 0 && applied.compareTo(totalAmount) != 0) {
                    throw new IllegalArgumentException("Only the final tender may produce change.");
                }
            }
            if (applied.compareTo(totalAmount) != 0) {
                throw new IllegalArgumentException("Applied tenders must match the checkout total.");
            }
        }
    }

    private static BigDecimal money(BigDecimal value) {
        try {
            BigDecimal exact = value.setScale(2, RoundingMode.UNNECESSARY);
            if (exact.precision() > 16) {
                throw new IllegalArgumentException("Amount exceeds DECIMAL(16,2).");
            }
            return exact;
        } catch (ArithmeticException ex) {
            throw new IllegalArgumentException("Amount must be exact to the sen.", ex);
        }
    }
}
