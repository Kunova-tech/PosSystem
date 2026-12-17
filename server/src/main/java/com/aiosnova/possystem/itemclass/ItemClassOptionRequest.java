package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

public record ItemClassOptionRequest(
        @Positive Long id,
        @Positive Long itemId,
        @Size(max = 150) String remarkText,
        @DecimalMin("0.00") @Digits(integer = 10, fraction = 2) BigDecimal additionalPrice,
        @NotNull @PositiveOrZero Integer displayOrder,
        @NotBlank @Pattern(regexp = "ACTIVE|INACTIVE") String status) {
    public ItemClassOptionRequest {
        if (remarkText != null) {
            remarkText = remarkText.strip();
        }
        if (additionalPrice == null) {
            additionalPrice = BigDecimal.ZERO;
        }
    }

    @AssertTrue(message = "Provide either an item ID or non-blank remark text.")
    public boolean isSourceValid() {
        return itemId != null ? remarkText == null : remarkText != null && !remarkText.isBlank();
    }
}
