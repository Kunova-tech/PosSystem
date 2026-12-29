package com.aiosnova.possystem.payment;

import com.aiosnova.possystem.payment.PaymentModels.MethodType;
import jakarta.validation.constraints.*;
import java.util.List;

public record PaymentMethodRequest(@NotBlank @Size(max = 100) String name, @NotNull MethodType methodType) {
    public record Status(@NotNull Boolean active) {}
    public record Reorder(@NotEmpty List<@NotNull @Positive Long> orderedIds) {}
}
