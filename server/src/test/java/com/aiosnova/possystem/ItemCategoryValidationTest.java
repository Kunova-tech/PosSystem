package com.aiosnova.possystem;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.item.CreateItemRequest;
import com.aiosnova.possystem.item.Item;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentService;
import com.aiosnova.possystem.item.ItemPriceRepository;
import com.aiosnova.possystem.item.ItemPriceRequest;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.UpdateItemRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ItemCategoryValidationTest {
    private ItemRepository items;
    private ItemPriceRepository prices;
    private CategoryRepository categories;
    private ItemService service;

    private Item item(Long categoryId) {
        return new Item(7L, 1L, categoryId, "COFFEE", "Coffee", "Coffee", null, null, null,
                null, "CUP", BigDecimal.ZERO, null, false, false, false, false, ProductMode.ITEM, "ACTIVE", null, null);
    }

    private List<ItemPriceRequest> priceRequests() {
        return List.of(new ItemPriceRequest(null, "Regular", new BigDecimal("10.00"), true));
    }

    private CreateItemRequest createRequest(Long categoryId) {
        return new CreateItemRequest("COFFEE", "Coffee", "Coffee", null, null, null, null,
                "CUP", BigDecimal.ZERO, null, categoryId, false, false, false, false, priceRequests(), null, null);
    }

    private UpdateItemRequest updateRequest(Long categoryId) {
        return new UpdateItemRequest("COFFEE", "Coffee", "Coffee", null, null, null, null,
                "CUP", BigDecimal.ZERO, BigDecimal.ZERO, null, categoryId, false, false, false, false, "ACTIVE", priceRequests(), null, null);
    }

    @BeforeEach
    void setUp() {
        items = mock(ItemRepository.class);
        prices = mock(ItemPriceRepository.class);
        categories = mock(CategoryRepository.class);
        service = new ItemService(items, prices, categories, mock(ItemClassAssignmentService.class));
        when(items.lockActiveCatalog(1L)).thenReturn(true);
        when(items.create(any())).thenReturn(7L);
        when(items.update(any())).thenReturn(1);
        when(items.findById(1L, 7L)).thenReturn(Optional.of(item(null)));
        when(prices.findAllByItemId(1L, 7L)).thenReturn(List.of());
        when(categories.findById(1L, 1L)).thenReturn(Optional.of(
                new Category(1L, 1L, null, "OLD", "Old category", null, null, 0, "INACTIVE", null, null)));
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(
                new Category(2L, 1L, null, "NEW", "Active category", null, null, 1, "ACTIVE", null, null)));
    }

    @Test
    void newItemCannotUseInactiveCategory() {
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L, createRequest(1L)));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(items, never()).create(any());
        verify(prices, never()).create(any());
    }

    @Test
    void existingItemCannotSwitchToInactiveCategory() {
        var error = assertThrows(ResponseStatusException.class, () -> service.update(1L, 7L, updateRequest(1L)));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(items, never()).update(any());
        verify(prices, never()).clearDefaults(any(), any());
    }

    @Test
    void existingInactiveAssignmentCanBeRetainedDuringAnEdit() {
        when(items.findById(1L, 7L)).thenReturn(Optional.of(item(1L)));
        service.update(1L, 7L, updateRequest(1L));
        verify(items).update(any());
    }

    @Test
    void activeCategoryCanBeUsedForCreateAndUpdate() {
        service.create(1L, createRequest(2L));
        service.update(1L, 7L, updateRequest(2L));
        verify(items).create(any());
        verify(items).update(any());
    }

    @Test
    void categoryRemainsOptional() {
        service.create(1L, createRequest(null));
        verify(items).create(any());
    }

    @Test
    void otherCatalogCategoryIsNotUsedAsAFallback() {
        when(categories.findById(2L, 99L)).thenReturn(Optional.of(
                new Category(99L, 2L, null, "OTHER", "Other catalog", null, null, 0, "ACTIVE", null, null)));
        when(categories.findById(1L, 99L)).thenReturn(Optional.empty());
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L, createRequest(99L)));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        verify(categories, never()).findById(2L, 99L);
        verify(items, never()).create(any());
        verify(prices, never()).create(any());
    }

    @Test
    void missingOrOtherCatalogCategoryIsRejected() {
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L, createRequest(99L)));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        verify(items, never()).create(any());
    }
}
