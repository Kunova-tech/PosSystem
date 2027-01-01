package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

public record PaymentRequest(
        @NotNull UUID requestKey,
        @NotNull UUID sessionId,
        @NotNull @Positive Long tableId,
        @NotEmpty @Size(max = 1000, message = "Select at most {max} portions per checkout.")
        List<@NotNull @Valid Unit> units,
        @NotNull @DecimalMin("0.00") @Digits(integer = 14, fraction = 2) BigDecimal totalAmount,
        @NotNull @Size(max = 50, message = "Use at most {max} tenders per checkout.")
        List<@NotNull @Valid Tender> tenders,
        @Size(max = 255) String zeroAmountReason) {

    public record Unit(@NotNull UUID id, @NotNull @Min(0) Integer version) {}

    public record Tender(
            @NotNull @Positive Long paymentMethodId,
            @NotNull MethodType expectedMethodType,
            @Size(max = 100) String expectedMethodName,
            @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal appliedAmount,
            @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal receivedAmount) {}

    public PaymentRequest {
        // Preserve invalid null entries for Bean Validation while freezing the submitted selection.
        if (units != null) units = Collections.unmodifiableList(new ArrayList<>(units));
        if (tenders != null) tenders = Collections.unmodifiableList(new ArrayList<>(tenders));
        if (zeroAmountReason != null) zeroAmountReason = zeroAmountReason.strip();
    }

    @JsonIgnore
    @AssertTrue(message = "Select each order portion only once.")
    public boolean isSelectionDistinct() {
        if (units == null) return true;
        var ids = new HashSet<UUID>();
        for (var unit : units) {
            if (unit != null && !ids.add(unit.id())) return false;
        }
        return true;
    }

    @JsonIgnore
    @AssertTrue(message = "Zero totals require a reason and no tenders. Positive totals require tenders and no reason.")
    public boolean isSettlementSpecified() {
        if (totalAmount == null || tenders == null) return true;
        return totalAmount.signum() == 0
                ? tenders.isEmpty() && zeroAmountReason != null && !zeroAmountReason.isBlank()
                : !tenders.isEmpty() && zeroAmountReason == null;
    }
}
