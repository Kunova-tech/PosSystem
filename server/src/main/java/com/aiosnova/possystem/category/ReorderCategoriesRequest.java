package com.aiosnova.possystem.category;

import java.util.List;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record ReorderCategoriesRequest(
        @Positive Long parentId,
        @NotNull List<@NotNull @Positive Long> orderedIds
) {
}
