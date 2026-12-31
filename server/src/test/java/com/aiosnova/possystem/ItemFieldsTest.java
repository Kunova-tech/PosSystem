package com.aiosnova.possystem;

import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.item.CreateItemRequest;
import com.aiosnova.possystem.item.Item;
import com.aiosnova.possystem.item.ItemPrice;
import com.aiosnova.possystem.item.ItemRepository.ItemListRow;
import com.aiosnova.possystem.item.ItemResponse;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.itemclass.ItemClassAssignment;
import com.aiosnova.possystem.itemclass.PricingMode;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentService;
import com.aiosnova.possystem.item.ItemNameConflictException;
import com.aiosnova.possystem.item.ItemCodeConflictException;
import com.aiosnova.possystem.item.ItemPriceRepository;
import com.aiosnova.possystem.item.ItemPriceRequest;
import com.aiosnova.possystem.item.ItemRepository;
import com.aiosnova.possystem.item.ItemService;
import com.aiosnova.possystem.item.ItemQuantityConflictException;
import com.aiosnova.possystem.item.UpdateItemRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

class ItemFieldsTest {
    private ItemRepository items;
    private ItemPriceRepository prices;
    private CategoryRepository categories;
    private ItemService service;
    private ItemClassAssignmentService assignments;

    private Item current(BigDecimal quantity) {
        return current(1L, quantity);
    }

    private Item current(Long catalogId, BigDecimal quantity) {
        return new Item(7L, catalogId, null, "COFFEE", "Vanilla Latte", "Coffee with milk", null, null, null,
                null, "CUP", quantity, null, false, false, false, false, ProductMode.ITEM, "ACTIVE", null, null);
    }

    private List<ItemPriceRequest> priceRequests() {
        return List.of(new ItemPriceRequest(null, "Regular", new BigDecimal("10.00"), true));
    }

    private CreateItemRequest create(String name, BigDecimal quantity) {
        return create(name, quantity, null);
    }

    private CreateItemRequest create(String name, BigDecimal quantity, Long categoryId) {
        return new CreateItemRequest("COFFEE", name, "Coffee with milk", null, null, null, null,
                "CUP", quantity, null, categoryId, false, false, false, false, priceRequests(), null, null);
    }

    private UpdateItemRequest update(BigDecimal quantity, BigDecimal expected) {
        return update(quantity, expected, null);
    }

    private UpdateItemRequest update(BigDecimal quantity, BigDecimal expected, Long categoryId) {
        return new UpdateItemRequest("COFFEE", "Vanilla Latte", "Coffee with milk", null, null, null, null,
                "CUP", quantity, expected, null, categoryId, false, false, false, false, "ACTIVE", priceRequests(), null, null);
    }

    @Test
    void itemResponsesReportPhotoPresenceForListsAndDetails() {
        when(items.findById(1L, 7L)).thenReturn(Optional.of(current(BigDecimal.ONE)));
        when(items.findAllByCatalogId(1L))
                .thenReturn(List.of(new ItemListRow(current(BigDecimal.ONE), false)))
                .thenReturn(List.of(new ItemListRow(current(BigDecimal.ONE), true)));
        when(assignments.byItem(1L)).thenReturn(java.util.Map.of());
        assertEquals(false, service.findById(1L, 7L).hasImage());
        assertEquals(false, service.findAll(1L).get(0).hasImage());
        when(items.findImageKey(7L)).thenReturn("possystem/items/7");
        assertEquals(true, service.findById(1L, 7L).hasImage());
        assertEquals(true, service.findAll(1L).get(0).hasImage());
    }

    @Test
    void listPreservesPricesAssignmentsImagesAndSourceCompany() {
        var coffee = current(2L, BigDecimal.ONE);
        var tea = new Item(9L, 2L, null, "TEA", "Tea", null, null, null, null,
                null, "CUP", BigDecimal.ZERO, null, false, false, false, false, ProductMode.ITEM, "INACTIVE", null, null);
        var regular = new ItemPrice(1L, 2L, 7L, "Regular", new BigDecimal("9.90"), true, null, null);
        var promo = new ItemPrice(2L, 2L, 7L, "Promo", new BigDecimal("7.50"), false, null, null);
        var teaPrice = new ItemPrice(3L, 2L, 9L, "Regular", BigDecimal.ZERO, true, null, null);
        var sugar = new ItemClassAssignment(1L, 2L, 7L, 8L, 1, 1, 1, PricingMode.INCLUDED, null, null);
        var ice = new ItemClassAssignment(2L, 2L, 7L, 6L, 0, 1, 2, PricingMode.INCLUDED, null, null);
        when(items.findAllByCatalogId(2L)).thenReturn(List.of(
                new ItemListRow(coffee, true), new ItemListRow(tea, false)));
        when(prices.findAllByCatalogId(2L)).thenReturn(List.of(regular, promo, teaPrice));
        when(items.findOwnerName(2L)).thenReturn("Acme Retail");
        when(assignments.byItem(2L)).thenReturn(java.util.Map.of(7L, List.of(sugar, ice)));

        assertEquals(List.of(
                ItemResponse.from(coffee, 2L, List.of(regular, promo), List.of(sugar, ice), true, "Acme Retail"),
                ItemResponse.from(tea, 2L, List.of(teaPrice), List.of(), false, "Acme Retail")), service.findAll(2L));
        verify(items).findAllByCatalogId(2L);
        verify(items).findCentralCatalog();
        verify(items).findOwnerName(2L);
        verify(prices).findAllByCatalogId(2L);
        verify(assignments).byItem(2L);
        verifyNoMoreInteractions(items, prices, assignments);
    }

    @Test
    void emptyCatalogSkipsPriceAndAssignmentReads() {
        when(items.findAllByCatalogId(2L)).thenReturn(List.of());
        assertEquals(List.of(), service.findAll(2L));
        verify(items).findAllByCatalogId(2L);
        verifyNoMoreInteractions(items, prices, assignments);
    }

    @BeforeEach
    void setUp() {
        items = mock(ItemRepository.class);
        prices = mock(ItemPriceRepository.class);
        categories = mock(CategoryRepository.class);
        assignments = mock(ItemClassAssignmentService.class);
        service = new ItemService(items, prices, categories, assignments);
        when(items.lockActiveCatalog(1L)).thenReturn(true);
        when(items.create(any())).thenReturn(7L);
        when(items.update(any())).thenReturn(1);
        when(items.findById(1L, 7L)).thenReturn(Optional.of(current(new BigDecimal("25.125"))));
        when(prices.findAllByItemId(1L, 7L)).thenReturn(List.of());
    }

    @Test
    void rejectsIncompatibleOpenItemSettings() {
        for (var mode : List.of(ProductMode.CHOOSER, ProductMode.ITEM)) {
            var request = new CreateItemRequest("OPEN", "Open Item", "Special", null, null, null, null,
                    "CUP", BigDecimal.ZERO, null, null, false, false, mode == ProductMode.CHOOSER,
                    true, priceRequests(), mode, null);
            assertEquals(400, assertThrows(ResponseStatusException.class,
                    () -> service.create(1L, request)).getStatusCode().value());
        }
        verify(items, never()).create(any());
    }

    private void category(String status) {
        when(categories.findById(1L, 2L)).thenReturn(Optional.of(
                new Category(2L, 1L, null, "DRINKS", "Drinks", null, null, 0, status, null, null)));
    }

    @Test
    void inactiveCatalogCannotCreateUpdateOrDeleteItems() {
        when(items.lockActiveCatalog(1L)).thenReturn(false);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.create(1L, create("Vanilla Latte", BigDecimal.ZERO))).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.update(1L, 7L, update(BigDecimal.ZERO, BigDecimal.ZERO))).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.delete(1L, 7L)).getStatusCode());
        verify(items, never()).create(any());
        verify(items, never()).update(any());
        verify(items, never()).softDelete(any(), any());
        verify(prices, never()).create(any());
    }

    @Test
    void softDeletionIsScopedToTheSelectedCatalogAndDoesNotDeletePrices() {
        Item active = current(BigDecimal.ZERO);
        when(items.findById(1L, 7L)).thenReturn(Optional.of(new Item(active.id(), active.catalogId(),
                active.categoryId(), active.code(), active.name(), active.description(), active.longDescription(),
                active.shortDescription(), active.kitchenDescription(), active.barcode(), active.uomCode(),
                active.itemQuantity(), active.kitchenQueue(), active.weighingItem(), active.lotTracking(),
                active.openItem(), active.allowNameOverride(), active.productMode(), "INACTIVE", active.createdAt(), active.updatedAt())));
        when(items.softDelete(1L, 7L)).thenReturn(1);
        when(items.lockActiveCatalog(2L)).thenReturn(true);
        when(items.findById(2L, 7L)).thenReturn(Optional.empty());

        service.delete(1L, 7L);
        verify(assignments).requireUnreferenced(1L, 7L);
        verify(items).softDelete(1L, 7L);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.delete(2L, 7L)).getStatusCode());
        verify(items, never()).softDelete(2L, 7L);
        verify(prices, never()).deleteById(any(), any(), any());
    }

    @Test
    void legacyEditsPreserveProductModeAndOmitAssignments() {
        var quantity = new BigDecimal("25.125");
        when(items.findById(1L, 7L)).thenReturn(Optional.of(
                new Item(7L, 1L, null, "COFFEE", "Vanilla Latte", "Coffee", null, null, null,
                        null, "CUP", quantity, null, false, false, false, false, ProductMode.COMBO, "ACTIVE", null, null)));
        var response = service.update(1L, 7L, update(quantity, quantity));
        assertEquals(ProductMode.COMBO, response.productMode());
        verify(items).update(argThat(row -> row.productMode() == ProductMode.COMBO));
        verify(assignments, never()).save(any(), any(), any(), any(), any());
    }

    @Test
    void newItemsCannotSelectInactiveCategories() {
        category("INACTIVE");
        var error = assertThrows(ResponseStatusException.class,
                () -> service.create(1L, create("Vanilla Latte", BigDecimal.ZERO, 2L)));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(items, never()).create(any());
        verify(prices, never()).create(any());
    }

    @Test
    void existingItemsCannotBeReassignedToInactiveCategories() {
        category("INACTIVE");
        var error = assertThrows(ResponseStatusException.class,
                () -> service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125"), 2L)));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(items, never()).update(any());
        verify(prices, never()).clearDefaults(any(), any());
    }

    @Test
    void activeCategoryAssignmentsRemainSupported() {
        category("ACTIVE");
        service.create(1L, create("Vanilla Latte", BigDecimal.ZERO, 2L));
        service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125"), 2L));
        verify(items).create(argThat(item -> Long.valueOf(2L).equals(item.categoryId())));
        verify(items).update(argThat(item -> Long.valueOf(2L).equals(item.categoryId())));
    }

    @Test
    void previouslyAssignedInactiveCategoryCanBeRetainedDuringEdits() {
        category("INACTIVE");
        when(items.findById(1L, 7L)).thenReturn(Optional.of(
                new Item(7L, 1L, 2L, "COFFEE", "Vanilla Latte", "Coffee with milk", null, null, null,
                        null, "CUP", new BigDecimal("25.125"), null, false, false, false, false, ProductMode.ITEM, "ACTIVE", null, null)));
        service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125"), 2L));
        verify(items).update(any());
    }

    @Test
    void duplicateNonDeletedNameIsRejectedBeforeWriting() {
        when(items.nameExists(1L, "Vanilla Latte", null)).thenReturn(true);
        assertThrows(ItemNameConflictException.class, () -> service.create(1L, create("  Vanilla Latte  ", BigDecimal.ZERO)));
        verify(items, never()).create(any());
        verify(prices, never()).create(any());
    }

    @Test
    void nameReleasedBySoftDeletionCanBeUsedForCreateAndUpdate() {
        when(items.nameExists(1L, "Vanilla Latte", null)).thenReturn(false);
        when(items.nameExists(1L, "Vanilla Latte", 7L)).thenReturn(false);
        service.create(1L, create("Vanilla Latte", BigDecimal.ZERO));
        service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125")));
        verify(items).create(any());
        verify(items).update(any());
    }

    @Test
    void reusingANameDoesNotAllowReusingADeletedItemsCode() {
        when(items.nameExists(1L, "Vanilla Latte", null)).thenReturn(false);
        when(items.create(any())).thenThrow(new DuplicateKeyException("uk_item_catalog_code"));
        when(items.codeExists(1L, "COFFEE")).thenReturn(true);
        var error = assertThrows(ItemCodeConflictException.class,
                () -> service.create(1L, create("Vanilla Latte", BigDecimal.ZERO)));
        assertEquals("This item code is unavailable.", error.getMessage());
        verify(prices, never()).create(any());
    }

    @Test
    void updatingToAReservedCodeReturnsTheFieldSpecificConflict() {
        when(items.update(any())).thenThrow(new DuplicateKeyException("uk_item_catalog_code"));
        when(items.codeExistsExcludingItem(1L, "COFFEE", 7L)).thenReturn(true);
        assertThrows(ItemCodeConflictException.class,
                () -> service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125"))));
        verify(prices, never()).clearDefaults(any(), any());
    }

    @Test
    void priceConflictsDoNotMarkTheItemsOwnCodeUnavailable() {
        when(items.codeExists(1L, "COFFEE")).thenReturn(true);
        when(prices.create(any())).thenThrow(new DuplicateKeyException("uk_item_price"));
        var createError = assertThrows(ResponseStatusException.class,
                () -> service.create(1L, create("Vanilla Latte", BigDecimal.ZERO)));
        assertEquals(HttpStatus.CONFLICT, createError.getStatusCode());
        when(items.codeExistsExcludingItem(1L, "COFFEE", 7L)).thenReturn(false);
        var updateError = assertThrows(ResponseStatusException.class,
                () -> service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125"))));
        assertEquals(HttpStatus.CONFLICT, updateError.getStatusCode());
    }

    @Test
    void createPersistsTrimmedNameAndDecimalQuantity() {
        service.create(1L, create("  Vanilla Latte  ", new BigDecimal("0.125")));
        verify(items).create(argThat(item -> item.name().equals("Vanilla Latte")
                && item.description().equals("Coffee with milk") && item.itemQuantity().compareTo(new BigDecimal("0.125")) == 0));
        verify(items).nameExists(1L, "Vanilla Latte", null);
    }

    @Test
    void namesAreScopedByCatalogAndUpdatesExcludeTheirOwnId() {
        when(items.lockActiveCatalog(2L)).thenReturn(true);
        when(items.findById(2L, 7L)).thenReturn(Optional.of(current(2L, BigDecimal.ZERO)));
        when(prices.findAllByItemId(2L, 7L)).thenReturn(List.of());
        service.create(2L, create("Vanilla Latte", BigDecimal.ZERO));
        verify(items).nameExists(2L, "Vanilla Latte", null);
        service.update(1L, 7L, update(new BigDecimal("25.125"), new BigDecimal("25.125")));
        verify(items).nameExists(1L, "Vanilla Latte", 7L);
    }

    @Test
    void staleStockCannotOverwriteAnotherEdit() {
        assertThrows(ItemQuantityConflictException.class,
                () -> service.update(1L, 7L, update(new BigDecimal("30"), new BigDecimal("20"))));
        verify(items, never()).update(any());
        verify(prices, never()).clearDefaults(any(), any());
    }

    @Test
    void repeatedAbsoluteStockSaveDoesNotAddStockAgain() {
        var request = update(new BigDecimal("30"), new BigDecimal("25.125"));
        service.update(1L, 7L, request);
        when(items.findById(1L, 7L)).thenReturn(Optional.of(current(new BigDecimal("30.000"))));
        service.update(1L, 7L, request);
        verify(items, times(2)).update(argThat(item -> item.itemQuantity().compareTo(new BigDecimal("30")) == 0));
    }

    @Test
    void quantityBoundariesAreEnforcedBeforeWriting() {
        for (BigDecimal quantity : new BigDecimal[]{new BigDecimal("-0.001"), new BigDecimal("0.0001"), new BigDecimal("100000000000"), null}) {
            assertThrows(ResponseStatusException.class, () -> service.create(1L, create("Vanilla Latte", quantity)));
        }
        verify(items, never()).create(any());
        service.create(1L, create("Vanilla Latte", new BigDecimal("99999999999.999")));
        verify(items).create(any());
    }
}
