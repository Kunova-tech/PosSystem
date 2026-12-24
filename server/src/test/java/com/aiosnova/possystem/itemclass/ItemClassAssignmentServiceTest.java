package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

import com.aiosnova.possystem.item.ItemPriceRequest;
import com.aiosnova.possystem.item.ProductMode;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Availability;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Link;
import com.aiosnova.possystem.itemclass.ItemClassAssignmentRepository.Requirement;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ItemClassAssignmentServiceTest {
    private final ItemClassAssignmentRepository repository = mock(ItemClassAssignmentRepository.class);
    private final ItemClassAssignmentService service = new ItemClassAssignmentService(repository);
    private final List<ItemPriceRequest> zero = List.of(new ItemPriceRequest(null, "Regular", BigDecimal.ZERO, true));
    private final ItemClassAssignmentRequest topping =
            new ItemClassAssignmentRequest(7L, 0, 3, 2, PricingMode.ADDITIONAL_PRICE);

    private void available(ItemClassType type, int count) {
        when(repository.availability(1L, Set.of(7L))).thenReturn(List.of(new Availability(7L, type, "ACTIVE", count, 0)));
    }

    private void save(ItemClassAssignmentRequest... rows) {
        service.save(1L, 10L, ProductMode.ITEM, zero, List.of(rows));
    }

    private void existing() {
        when(repository.findByItemId(1L, 10L)).thenReturn(List.of(
                new ItemClassAssignment(42L, 1L, 10L, 7L, 0, 3, 2, PricingMode.ADDITIONAL_PRICE, null, null)));
    }

    @Test
    void maxIsACeilingButMinimumMustBeAvailable() {
        available(ItemClassType.ITEM, 2);
        save(topping);
        verify(repository).create(1L, 10L, topping);
        var required = new ItemClassAssignmentRequest(7L, 3, 3, 0, PricingMode.INCLUDED);
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> save(required)).getStatusCode());
        verify(repository, never()).create(1L, 10L, required);
    }

    @Test
    void omittedListAndIdenticalRequestsPreserveIdsAndEmptyListClears() {
        existing();
        available(ItemClassType.ITEM, 2);
        service.save(1L, 10L, ProductMode.ITEM, zero, null);
        save(topping);
        save(topping);
        verify(repository, never()).create(any(), any(), any());
        verify(repository, never()).update(any(), any(), any());
        verify(repository, never()).delete(any(), any(), any());
        var changed = new ItemClassAssignmentRequest(7L, 1, 2, 0, PricingMode.INCLUDED);
        save(changed);
        verify(repository).update(1L, 10L, changed);
        save();
        verify(repository).delete(1L, 10L, 7L);
    }

    @Test
    void rejectsDuplicatesForeignMissingAndInactiveClasses() {
        assertThrows(ResponseStatusException.class, () -> save(topping, topping));
        assertThrows(ResponseStatusException.class, () -> save(topping));
        when(repository.availability(1L, Set.of(7L))).thenReturn(List.of(
                new Availability(7L, ItemClassType.ITEM, "INACTIVE", 0, 0)));
        assertThrows(ResponseStatusException.class, () -> save(topping));
        verify(repository, never()).create(any(), any(), any());
    }

    @Test
    void chooserRequiresExactlyOneItemGroupAndZeroAcrossEveryParentPrice() {
        var choice = new ItemClassAssignmentRequest(7L, 1, 1, 1, PricingMode.ITEM_PRICE);
        var second = new ItemClassAssignmentRequest(8L, 1, 1, 2, PricingMode.ITEM_PRICE);
        available(ItemClassType.ITEM, 2);
        service.save(1L, 10L, ProductMode.CHOOSER, zero, List.of(choice));
        verify(repository).create(1L, 10L, choice);
        var prices = List.of(zero.getFirst(), new ItemPriceRequest(null, "Member", BigDecimal.ONE, false));
        assertThrows(ResponseStatusException.class, () -> service.save(1L, 10L, ProductMode.CHOOSER, prices, List.of(choice)));
        assertThrows(ResponseStatusException.class, () -> service.save(1L, 10L, ProductMode.CHOOSER, zero, List.of()));
        assertThrows(ResponseStatusException.class, () -> save(choice));
        assertThrows(ResponseStatusException.class, () -> service.save(1L, 10L, ProductMode.COMBO, zero, List.of(choice)));
        when(repository.availability(1L, Set.of(7L, 8L))).thenReturn(List.of(
                new Availability(7L, ItemClassType.ITEM, "ACTIVE", 1, 0),
                new Availability(8L, ItemClassType.ITEM, "ACTIVE", 1, 0)));
        assertThrows(ResponseStatusException.class, () ->
                service.save(1L, 10L, ProductMode.CHOOSER, zero, List.of(choice, second)));
        available(ItemClassType.REMARK, 2);
        assertThrows(ResponseStatusException.class, () -> service.save(1L, 10L, ProductMode.CHOOSER, zero, List.of(choice)));
        service.save(1L, 10L, ProductMode.COMBO, zero, List.of());
    }

    @Test
    void sharedClassAndChildDeactivationProtectAllActiveParents() {
        when(repository.referencingClasses(1L, 55L)).thenReturn(List.of(7L));
        when(repository.requirements(1L, Set.of(7L))).thenReturn(List.of(
                new Requirement(7L, "COFFEE", 1), new Requirement(7L, "TEA", 3)));
        available(ItemClassType.ITEM, 2);
        var error = assertThrows(ResponseStatusException.class, () -> service.afterItemDisabled(1L, 55L));
        assertTrue(error.getReason().contains("TEA"));
        assertThrows(ResponseStatusException.class, () -> service.afterClassUpdate(1L, 7L, false));
        assertThrows(ResponseStatusException.class, () -> service.requireUnreferenced(1L, 55L));
        service.requireUnreferenced(2L, 55L);
        available(ItemClassType.ITEM, 3);
        service.afterItemDisabled(1L, 55L);
        service.afterClassUpdate(1L, 7L, false);
    }

    @Test
    void preventsDirectAndIndirectCyclesOnEitherSideOfRelationship() {
        available(ItemClassType.ITEM, 1);
        var parent = new Link(10L, 7L, false);
        when(repository.links(1L)).thenReturn(List.of(parent, new Link(10L, 7L, true)));
        assertThrows(ResponseStatusException.class, () -> save(topping));
        when(repository.links(1L)).thenReturn(List.of(parent, new Link(11L, 7L, true),
                new Link(11L, 8L, false), new Link(10L, 8L, true)));
        assertThrows(ResponseStatusException.class, () -> save(topping));
        assertThrows(ResponseStatusException.class, () -> service.afterClassUpdate(1L, 8L, true));
    }

    @Test
    void sharedChildAndOverlappingClassAndItemIdsDoNotFormACycle() {
        available(ItemClassType.ITEM, 1);
        when(repository.links(1L)).thenReturn(List.of(
                new Link(10L, 7L, false), new Link(7L, 7L, true),
                new Link(10L, 8L, false), new Link(7L, 8L, true)));
        save(topping);
        service.afterClassUpdate(1L, 7L, true);
    }
}
