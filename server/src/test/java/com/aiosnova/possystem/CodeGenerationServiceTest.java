package com.aiosnova.possystem;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.code.CodeGenerationService;

import com.aiosnova.possystem.item.ItemRepository;
import java.util.Optional;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verifyNoInteractions;

class CodeGenerationServiceTest {

    private CategoryRepository categories;
    private ItemRepository items;
    private CodeGenerationService service;

    private Category category(String prefix, String status) {
        return new Category(2L, 1L, null, "001", "Drinks", null, prefix, 0, status, null, null);
    }

    @BeforeEach
    void setUp() {

        categories = mock(CategoryRepository.class);
        items = mock(ItemRepository.class);
        service = new CodeGenerationService(categories, items);

        when(categories.highestNumericCode(any())).thenReturn(BigDecimal.ZERO);
        when(items.highestNumericCode(any(), any())).thenReturn(BigDecimal.ZERO);
    }

    @Test
    void categoryCodesSkipSavedCodesWithinTheCatalog() {
        when(categories.codeExists(1L, "001")).thenReturn(true);
        assertEquals("002", service.generateCategoryCode(1L).code());
        var calls = inOrder(categories);


        calls.verify(categories).codeExists(1L, "001");
    }

    @Test
    void categoryCodesIgnoreItemPrefixesAndCanPass999() {
        when(categories.highestNumericCode(1L)).thenReturn(new BigDecimal("998"), new BigDecimal("999"));
        assertEquals("999", service.generateCategoryCode(1L).code());
        assertEquals("1000", service.generateCategoryCode(1L).code());
        verify(categories, never()).findById(any(), any());
    }

    @Test
    void itemCodesUseTheSelectedCategoryPrefix() {
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category(" BEV ", "ACTIVE")));

        assertEquals("BEV-001", service.generateItemCode(1L, 2L).code());
        verify(items).codeExists(1L, "BEV-001");
    }

    @Test
    void existingTrailingHyphenIsNotAddedTwice() {
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category("BEV-", "ACTIVE")));

        assertEquals("BEV-001", service.generateItemCode(1L, 2L).code());
    }

    @Test
    void missingOrBlankPrefixesUsePlainNumericItemCodes() {
        assertEquals("001", service.generateItemCode(1L, null).code());
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category(null, "ACTIVE")));
        assertEquals("001", service.generateItemCode(1L, 2L).code());
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category("  ", "ACTIVE")));
        assertEquals("001", service.generateItemCode(1L, 2L).code());
    }

    @Test
    void reservedItemCodesIncludingDeletedItemsAreSkipped() {
        when(items.codeExists(1L, "001")).thenReturn(true);
        assertEquals("002", service.generateItemCode(1L, null).code());
        verify(categories, never()).codeExists(any(), any());
    }

    @Test
    void inactiveAndOtherCatalogCategoriesCannotGenerateItemCodes() {
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category("BEV", "INACTIVE")));
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.generateItemCode(1L, 2L)).getStatusCode());
        when(categories.findById(1L, 2L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.generateItemCode(1L, 2L)).getStatusCode());
    }

    @Test
    void catalogAndCategoryIdsAreValidatedBeforePreviewingCodes() {
        for (Long id : new Long[]{null, 0L, -1L}) {
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.generateCategoryCode(id)).getStatusCode());
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.generateItemCode(id, null)).getStatusCode());
        }
        verifyNoInteractions(categories, items);
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> service.generateItemCode(1L, 0L)).getStatusCode());
    }

    @Test
    void catalogsAndCodeTypesHaveIndependentPreviews() {


        assertEquals("001", service.generateCategoryCode(1L).code());
        assertEquals("001", service.generateItemCode(1L, null).code());
        assertEquals("001", service.generateCategoryCode(3L).code());
        verify(categories).codeExists(3L, "001");
    }

    @Test
    void exhaustionDoesNotWrapAroundToAnOldCode() {
        when(categories.highestNumericCode(1L)).thenReturn(new BigDecimal(Long.MAX_VALUE));

        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.generateCategoryCode(1L)).getStatusCode());
    }

    @Test
    void manualItemCode011MakesTheNextGeneratedCode012() {
        when(items.highestNumericCode(1L, "")).thenReturn(new BigDecimal("11"));

        assertEquals("012", service.generateItemCode(1L, null).code());
    }

    @Test
    void manualPrefixedItemCodeContinuesWithinTheSelectedPrefix() {
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category("BEV", "ACTIVE")));
        when(items.highestNumericCode(1L, "BEV-")).thenReturn(new BigDecimal("11"));

        assertEquals("BEV-012", service.generateItemCode(1L, 2L).code());
    }

    @Test
    void manualCategoryCode011MakesTheNextGeneratedCode012() {
        when(categories.highestNumericCode(1L)).thenReturn(new BigDecimal("11"));

        assertEquals("012", service.generateCategoryCode(1L).code());
    }

    @Test
    void manualCodeBeyondTheSupportedRangeDoesNotOverflowOrRestart() {
        when(items.highestNumericCode(1L, "")).thenReturn(new BigDecimal("9223372036854775808"));
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.generateItemCode(1L, null)).getStatusCode());
    }

    @Test
    void repeatedUnsavedItemPreviewsMustNotAdvanceTheNumber() {
        when(items.highestNumericCode(1L, "")).thenReturn(new BigDecimal("11"));

        assertEquals("012", service.generateItemCode(1L, null).code());
        assertEquals("012", service.generateItemCode(1L, null).code());
    }

    @Test
    void repeatedUnsavedCategoryPreviewsMustNotAdvanceTheNumber() {
        assertEquals("001", service.generateCategoryCode(1L).code());
        assertEquals("001", service.generateCategoryCode(1L).code());
    }

    @Test
    void previewAdvancesOnlyWhenTheSavedMaximumChanges() {
        when(items.highestNumericCode(1L, "")).thenReturn(new BigDecimal("11"), new BigDecimal("11"), new BigDecimal("12"));
        assertEquals("012", service.generateItemCode(1L, null).code());
        assertEquals("012", service.generateItemCode(1L, null).code());
        assertEquals("013", service.generateItemCode(1L, null).code());
        verify(items, never()).create(any());
        verify(items, never()).update(any());
        verify(categories, never()).lockActiveCatalog(any());
        verify(categories, never()).create(any());
        verify(categories, never()).update(any());
    }

    @Test
    void theSamePrefixHasIndependentSavedMaximumsInDifferentCatalogs() {
        when(categories.findById(101L, 2L)).thenReturn(Optional.of(
                new Category(2L, 101L, null, "001", "Drinks", null, "BEV", 0, "ACTIVE", null, null)));
        when(categories.findById(202L, 3L)).thenReturn(Optional.of(
                new Category(3L, 202L, null, "001", "Drinks", null, "BEV", 0, "ACTIVE", null, null)));
        when(items.highestNumericCode(101L, "BEV-")).thenReturn(new BigDecimal("11"));
        when(items.highestNumericCode(202L, "BEV-")).thenReturn(new BigDecimal("99"));

        assertEquals("BEV-012", service.generateItemCode(101L, 2L).code());
        assertEquals("BEV-100", service.generateItemCode(202L, 3L).code());
        assertEquals("BEV-012", service.generateItemCode(101L, 2L).code());
        verify(items, never()).create(any());
        verify(items, never()).update(any());
    }

    @Test
    void unsavedPreviewsRemainIndependentAcrossPrefixes() {
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(category("BEV", "ACTIVE")));
        when(categories.findById(1L, 3L)).thenReturn(Optional.of(
                new Category(3L, 1L, null, "002", "Food", null, "FOOD", 1, "ACTIVE", null, null)));
        when(items.highestNumericCode(1L, "BEV-")).thenReturn(new BigDecimal("11"));
        when(items.highestNumericCode(1L, "FOOD-")).thenReturn(new BigDecimal("99"));
        assertEquals("BEV-012", service.generateItemCode(1L, 2L).code());
        assertEquals("FOOD-100", service.generateItemCode(1L, 3L).code());
        assertEquals("BEV-012", service.generateItemCode(1L, 2L).code());
    }
}
