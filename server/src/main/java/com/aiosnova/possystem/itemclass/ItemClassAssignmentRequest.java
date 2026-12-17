package com.aiosnova.possystem.itemclass;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

public record ItemClassAssignmentRequest(
        @NotNull @Positive Long classId,
        @NotNull @PositiveOrZero Integer minSelection,
        @NotNull @Positive Integer maxSelection,
        @NotNull @PositiveOrZero Integer displayOrder,
        @NotNull PricingMode pricingMode) {
    @AssertTrue(message = "Maximum selection must be at least minimum selection.")
    public boolean isSelectionRangeValid() {
        return minSelection == null || maxSelection == null || maxSelection >= minSelection;
    }

    @AssertTrue(message = "ITEM_PRICE requires exactly one selection.")
    public boolean isItemPriceSelectionValid() {
        return pricingMode != PricingMode.ITEM_PRICE
                || (Integer.valueOf(1).equals(minSelection) && Integer.valueOf(1).equals(maxSelection));
    }
}
