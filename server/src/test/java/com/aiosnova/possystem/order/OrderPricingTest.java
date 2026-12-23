package com.aiosnova.possystem.order;

import static com.aiosnova.possystem.order.OrderModels.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.aiosnova.possystem.item.*;
import com.aiosnova.possystem.itemclass.*;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class OrderPricingTest {
    ItemService items = mock(ItemService.class);
    ItemClassService classes = mock(ItemClassService.class);
    OrderPricing pricing = new OrderPricing(items, classes);
    ItemResponse base(PricingMode mode) {
        var item = mock(ItemResponse.class);
        when(item.id()).thenReturn(7L); when(item.code()).thenReturn("TEA"); when(item.name()).thenReturn("Tea");
        when(item.status()).thenReturn("ACTIVE");
        when(item.prices()).thenReturn(List.of(new ItemPrice(1L, 1L, 7L, "Regular", new BigDecimal("7.00"), true, null, null)));
        when(item.classAssignments()).thenReturn(List.of(new ItemClassAssignment(1L, 1L, 7L, 2L, 1, 1, 0, mode, null, null)));
        when(items.findById(1L, 7L)).thenReturn(item);
        var group = mock(ItemClassResponse.class);
        when(group.id()).thenReturn(2L); when(group.name()).thenReturn("Ice"); when(group.status()).thenReturn("ACTIVE");
        when(group.options()).thenReturn(List.of(new ItemClassOption(3L, 1L, 2L, null, "Less ice", new BigDecimal("0.50"), 0, "ACTIVE", null, null)));
        when(classes.findById(1L, 2L)).thenReturn(group);
        return item;
    }
    UnitRequest unit(String price, Long... options) {
        return new UnitRequest(7L, new BigDecimal(price), List.of(new Selection(2L, List.of(options))));
    }
    @Test void serverCalculatesAdditionalPriceAndSnapshotsNames() {
        base(PricingMode.ADDITIONAL_PRICE);
        var result = pricing.price(1L, unit("7.50", 3L));
        assertEquals(new BigDecimal("7.50"), result.price());
        assertEquals("Less ice", result.options().getFirst().name());
        assertEquals(new BigDecimal("0.50"), result.options().getFirst().price());
        verify(items).findById(1L, 7L);
    }
    @Test void includedOptionsAreFreeAndClientCannotOverrideThePrice() {
        base(PricingMode.INCLUDED);
        assertEquals(new BigDecimal("7.00"), pricing.price(1L, unit("7.00", 3L)).price());
        var error = assertThrows(ResponseStatusException.class, () -> pricing.price(1L, unit("0.00", 3L)));
        assertEquals(409, error.getStatusCode().value());
    }
    @Test void rejectsMissingDuplicateUnknownAndUnassignedSelections() {
        base(PricingMode.INCLUDED);
        assertThrows(ResponseStatusException.class, () -> pricing.price(1L, unit("7.00")));
        assertThrows(ResponseStatusException.class, () -> pricing.price(1L, unit("7.00", 3L, 3L)));
        assertThrows(ResponseStatusException.class, () -> pricing.price(1L, unit("7.00", 999L)));
        assertThrows(ResponseStatusException.class, () -> pricing.price(1L,
                new UnitRequest(7L, new BigDecimal("7.00"), List.of(new Selection(99L, List.of(3L))))));
    }
    @Test void selectedItemPriceUsesTheCurrentServerPrice() {
        base(PricingMode.ITEM_PRICE);
        var group = classes.findById(1L, 2L);
        when(group.options()).thenReturn(List.of(new ItemClassOption(3L, 1L, 2L, 8L, null, BigDecimal.ZERO, 0, "ACTIVE", null, null)));
        var subitem = mock(ItemResponse.class);
        when(subitem.status()).thenReturn("ACTIVE"); when(subitem.name()).thenReturn("Large tea");
        when(subitem.prices()).thenReturn(List.of(new ItemPrice(2L, 1L, 8L, "Regular", new BigDecimal("9.00"), true, null, null)));
        when(items.findById(1L, 8L)).thenReturn(subitem);
        assertEquals(new BigDecimal("9.00"), pricing.price(1L, unit("9.00", 3L)).price());
    }
}
