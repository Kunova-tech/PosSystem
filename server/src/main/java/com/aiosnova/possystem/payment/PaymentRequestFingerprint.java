package com.aiosnova.possystem.payment;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Comparator;
import java.util.HexFormat;

public final class PaymentRequestFingerprint {
    private PaymentRequestFingerprint() {}

    // Keep the encoding stable across releases so retries can match committed payments.
    public static String generate(long catalogId, PaymentCashier cashier, PaymentRequest request) {
        return generate(catalogId, cashier, request, true);
    }

    // v1 omitted types. Check them against the receipt snapshot before accepting a legacy retry.
    static boolean matchesLegacy(PaymentModels.Payment saved, PaymentCashier cashier, PaymentRequest request) {
        if (saved.tenders().size() != request.tenders().size()) return false;
        for (int i = 0; i < saved.tenders().size(); i++) {
            if (saved.tenders().get(i).methodType() != request.tenders().get(i).expectedMethodType()) return false;
        }
        return saved.requestFingerprint().equals(generate(saved.catalogId(), cashier, request, false));
    }

    private static String generate(long catalogId, PaymentCashier cashier, PaymentRequest request, boolean includeTypes) {
        var intent = new StringBuilder(includeTypes ? "payment-v2|" : "payment-v1|");
        intent.append(catalogId).append('|').append(request.sessionId()).append('|')
                .append(request.tableId()).append('|').append(sen(request.totalAmount())).append('|');
        appendText(intent, cashier.id());
        appendText(intent, request.zeroAmountReason());

        intent.append(request.units().size()).append('|');
        request.units().stream().sorted(Comparator.comparing(unit -> unit.id().toString()))
                .forEach(unit -> intent.append(unit.id()).append(':').append(unit.version()).append('|'));

        // Only the final tender may include change, so its position is significant.
        intent.append(request.tenders().size()).append('|');
        for (var tender : request.tenders()) {
            intent.append(tender.paymentMethodId()).append(':');
            if (includeTypes) intent.append(tender.expectedMethodType().name()).append(':');
            intent.append(sen(tender.appliedAmount()))
                    .append(':').append(sen(tender.receivedAmount())).append('|');
        }
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(intent.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is unavailable.", ex);
        }
    }

    private static void appendText(StringBuilder intent, String text) {
        if (text == null) intent.append("-1:|");
        else intent.append(text.length()).append(':').append(text).append('|');
    }

    private static long sen(BigDecimal amount) {
        return amount.movePointRight(2).longValueExact();
    }
}
