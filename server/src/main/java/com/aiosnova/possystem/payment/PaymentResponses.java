package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.order.OrderModels.OptionSnapshot;
import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class PaymentResponses {
    private PaymentResponses() {}

    static BigDecimal total(List<Unit> units) {
        return units.stream().map(Unit::price).reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
    }

    public record Unit(String id, int version, String orderId, String orderNumber, Long itemId, String code,
                       String name, BigDecimal price, String remark, List<OptionSnapshot> options) {}

    public record Checkout(Long tableId, String tableName, String sessionId, BigDecimal totalAmount, List<Unit> units) {}

    public record Tender(Long paymentMethodId, String methodName, MethodType methodType, BigDecimal appliedAmount,
                         BigDecimal receivedAmount, BigDecimal changeAmount) {}

    public record HistoryEntry(String paymentId, String receiptNumber, Instant paidAt, String tableName,
                               String cashierName, BigDecimal totalAmount, BigDecimal matchedAmount,
                               List<Tender> tenders) {}

    public record HistoryPage(int page, int size, long totalCount, BigDecimal totalAmount, List<HistoryEntry> items,
                              String timeZone) {}

    public record Receipt(String paymentId, String receiptNumber, String sessionId, String merchantName,
                          String outletAddress, PaymentModels.ReceiptProfile profile,
                          String tableName, String cashierName, Instant paidAt, String zeroAmountReason,
                          BigDecimal totalAmount, BigDecimal receivedAmount, BigDecimal changeAmount,
                          List<Tender> tenders, List<Unit> units, String timeZone) {}
}
