package com.aiosnova.possystem.order;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

public final class OrderModels {
    private OrderModels() {}
    public record Selection(@NotNull @Positive Long classId,
                            @NotNull @Size(max=100) List<@NotNull @Positive Long> optionIds) {}
    public record UnitRequest(@NotNull @Positive Long itemId,
                              @NotNull @DecimalMin("0.00") @Digits(integer=14, fraction=2) BigDecimal expectedPrice,
                              @NotNull @Size(max=100) List<@NotNull @Valid Selection> selections,
                              @Size(max=150) String openItemName,
                              @DecimalMin("0.01") @Digits(integer=10, fraction=2) BigDecimal openItemPrice,
                              @Size(max=500) String remark) {
        public UnitRequest(Long itemId, BigDecimal expectedPrice, List<Selection> selections) {
            this(itemId, expectedPrice, selections, null, null, "");
        }
        public UnitRequest(Long itemId, BigDecimal expectedPrice, List<Selection> selections, String remark) {
            this(itemId, expectedPrice, selections, null, null, remark);
        }
        public UnitRequest(Long itemId, BigDecimal expectedPrice, List<Selection> selections,
                String openItemName, BigDecimal openItemPrice) {
            this(itemId, expectedPrice, selections, openItemName, openItemPrice, "");
        }
    }
    public record CreateRequest(@NotNull UUID requestKey, @NotNull @Positive Long tableId,
                                @NotNull @Size(max=250) String note,
                                @NotEmpty @Size(max=500) List<@NotNull @Valid UnitRequest> units) {}
    public record TransferRequest(@NotNull @Positive Long fromTableId, @NotNull @Positive Long toTableId,
                                  @NotEmpty @Size(max=500) List<@NotNull @Valid UnitVersion> units, boolean wholeTable) {
        public TransferRequest(Long fromTableId, Long toTableId, List<UnitVersion> units) {
            this(fromTableId, toTableId, units, false);
        }
    }
    public record UnitVersion(@NotNull UUID id, @Min(0) int version) {}
    public record EditUnitRequest(@NotNull @Positive Long tableId, @Min(0) int version,
                                  @Min(1) @Max(500) int quantity, @NotNull @Valid UnitRequest item) {}
    public record VoidOrderRequest(@NotNull @Positive Long tableId, @NotBlank @Size(max=500) String reason,
                                   @NotEmpty @Size(max=500) List<@NotNull @Valid UnitVersion> units) {}
    public record VoidRequest(@NotNull @Positive Long tableId, @Min(0) int version, @NotBlank @Size(max=500) String reason) {
        public VoidRequest(Long tableId, int version) { this(tableId, version, null); }
    }
    public record OptionSnapshot(Long classId, Long optionId, Long itemId, String className,
                                 String name, String pricingMode, BigDecimal price) {}
    public record PricedUnit(Long itemId, String code, String name, BigDecimal price, List<OptionSnapshot> options) {}
    public enum OpenItemFields {
        NONE, PRICE_ONLY, NAME_AND_PRICE;

        static OpenItemFields fromValidated(UnitRequest input) {
            if (input.openItemPrice() == null) return NONE;
            return input.openItemName() == null ? PRICE_ONLY : NAME_AND_PRICE;
        }

        boolean matches(UnitRequest input) {
            return (input.openItemPrice() != null) == (this != NONE)
                    && (input.openItemName() != null) == (this == NAME_AND_PRICE);
        }
    }
    public record Unit(String id, Long number, String orderId, Long itemId, String code, String name, BigDecimal price,
                       Long tableId, String paymentStatus, String kitchenStatus, int version,
                       List<OptionSnapshot> options, String remark, @JsonIgnore OpenItemFields openItemFields, String voidReason) {}
    public record Order(String id, String number, Long catalogId, Long originalTableId, String note,
                        LocalDateTime createdAt, List<Unit> units) {}
}
