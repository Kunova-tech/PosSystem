package com.aiosnova.possystem;

import com.aiosnova.possystem.category.CreateCategoryRequest;
import com.aiosnova.possystem.category.UpdateCategoryRequest;
import com.aiosnova.possystem.item.CreateItemRequest;
import com.aiosnova.possystem.item.UpdateItemRequest;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;

class DescriptionLengthValidationTest {
    @Test
    void categoryDescriptionsAndItemLongDescriptionsHaveTheSameLimitOnCreateAndUpdate() {
        try (ValidatorFactory factory = Validation.buildDefaultValidatorFactory()) {
            Validator validator = factory.getValidator();
            for (Class<?> type : new Class<?>[]{CreateCategoryRequest.class, UpdateCategoryRequest.class,
                    CreateItemRequest.class, UpdateItemRequest.class}) {
                String field = type == CreateCategoryRequest.class || type == UpdateCategoryRequest.class
                        ? "description" : "longDescription";
                assertTrue(validator.validateValue(type, field, null).isEmpty());
                assertTrue(validator.validateValue(type, field, "").isEmpty());
                for (String text : new String[]{"A".repeat(255), "茶".repeat(255)}) {
                    assertTrue(validator.validateValue(type, field, text).isEmpty());
                    assertFalse(validator.validateValue(type, field, text + "x").isEmpty());
                }
            }
        }
    }
}
