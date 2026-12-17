package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;
import java.util.List;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ItemClassModelTest {
    private static final ValidatorFactory factory = Validation.buildDefaultValidatorFactory();
    private static final Validator validator = factory.getValidator();

    @AfterAll
    static void closeValidator() {
        factory.close();
    }

    private ItemClassOptionRequest option(Long itemId, String text, BigDecimal amount) {
        return new ItemClassOptionRequest(null, itemId, text, amount, 0, "ACTIVE");
    }

    @Test
    void normalizesRemarkAndDefaultsPriceToZero() {
        var option = option(null, "  Less Sugar  ", null);
        assertEquals("Less Sugar", option.remarkText());
        assertEquals(BigDecimal.ZERO, option.additionalPrice());
        assertTrue(validator.validate(option).isEmpty());
        assertTrue(validator.validate(option(2L, null, new BigDecimal("9999999999.99"))).isEmpty());
    }

    @Test
    void requiresExactlyOneValidSource() {
        assertFalse(validator.validate(option(null, null, null)).isEmpty());
        assertFalse(validator.validate(option(null, "  ", null)).isEmpty());
        assertFalse(validator.validate(option(2L, "Pearl", null)).isEmpty());
        assertFalse(validator.validate(option(0L, null, null)).isEmpty());
    }

    @ParameterizedTest
    @ValueSource(strings = {"-0.01", "0.001", "10000000000.00"})
    void rejectsInvalidPricesInNestedOptions(String price) {
        var request = new CreateItemClassRequest("TOP", "Topping", ItemClassType.ITEM, null,
                List.of(option(2L, null, new BigDecimal(price))));
        assertTrue(validator.validate(request).stream().anyMatch(violation ->
                violation.getPropertyPath().toString().equals("options[0].additionalPrice")));
    }

    private boolean validSelection(int min, int max, PricingMode mode) {
        return validator.validate(new ItemClassAssignmentRequest(1L, min, max, 0, mode)).isEmpty();
    }

    @Test
    void validatesSelectionBoundsAndChooserCardinality() {
        assertTrue(validSelection(0, 3, PricingMode.ADDITIONAL_PRICE));
        assertTrue(validSelection(1, 1, PricingMode.ITEM_PRICE));
        assertFalse(validSelection(-1, 1, PricingMode.INCLUDED));
        assertFalse(validSelection(0, 0, PricingMode.INCLUDED));
        assertFalse(validSelection(2, 1, PricingMode.INCLUDED));
        assertFalse(validSelection(0, 1, PricingMode.ITEM_PRICE));
        assertFalse(validSelection(1, 2, PricingMode.ITEM_PRICE));
    }

    @Test
    void requiredDependsOnMinimumOnly() {
        var optional = new ItemClassAssignment(1L, 2L, 3L, 4L, 0, 3, 0, PricingMode.INCLUDED, null, null);
        var mandatory = new ItemClassAssignment(2L, 2L, 3L, 5L, 2, 3, 1, PricingMode.INCLUDED, null, null);
        assertFalse(optional.required());
        assertTrue(mandatory.required());
    }
}
