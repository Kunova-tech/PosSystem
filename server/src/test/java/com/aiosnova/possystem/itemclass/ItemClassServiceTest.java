package com.aiosnova.possystem.itemclass;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import com.aiosnova.possystem.item.ItemRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ItemClassServiceTest {
    private final ItemClassRepository classes = mock(ItemClassRepository.class);
    private final ItemClassOptionRepository options = mock(ItemClassOptionRepository.class);
    private final ItemRepository items = mock(ItemRepository.class);
    private final ItemClassAssignmentService assignments = mock(ItemClassAssignmentService.class);
    private final ItemClassService service = new ItemClassService(classes, options, items, assignments);

    private ItemClass value(String status) {
        return new ItemClass(7L, 1L, "TOP", "Topping", ItemClassType.ITEM, null, status, null, null, null);
    }

    private ItemClassOptionRequest item(Long id, Long itemId) {
        return new ItemClassOptionRequest(id, itemId, null, BigDecimal.ONE, 0, "ACTIVE");
    }

    private ItemClassOptionRequest remark(String text) {
        return new ItemClassOptionRequest(null, null, text, null, 0, "ACTIVE");
    }

    private CreateItemClassRequest create(ItemClassType type, ItemClassOptionRequest... rows) {
        return new CreateItemClassRequest(" TOP ", " Topping ", type, null, List.of(rows));
    }

    private UpdateItemClassRequest update(ItemClassOptionRequest... rows) {
        return new UpdateItemClassRequest("TOP", "Topping", ItemClassType.ITEM, null, "INACTIVE", List.of(rows));
    }

    private ItemClassOption existing(Long id, Long itemId, String status) {
        return new ItemClassOption(id, 1L, 7L, itemId, null, BigDecimal.ONE, 0, status, null, null);
    }

    @BeforeEach
    void setUp() {
        when(items.lockActiveCatalog(1L)).thenReturn(true);
        when(classes.findById(1L, 7L)).thenReturn(Optional.of(value("ACTIVE")));
        when(classes.create(any())).thenReturn(7L);
    }

    @Test
    void readsPreviewInAssignmentOrderIncludingEmptyClassesInOneQuery() {
        var ids = List.of(8L, 7L);
        var empty = new ItemClass(8L, 1L, "ICE", "Ice", ItemClassType.REMARK, null, "INACTIVE", null, null, null);
        var rows = List.of(existing(4L, 10L, "ACTIVE"), existing(5L, 11L, "INACTIVE"));
        when(classes.findPreviewRows(1L, ids)).thenReturn(List.of(
                new ItemClassRepository.PreviewRow(value("ACTIVE"), rows.get(0)),
                new ItemClassRepository.PreviewRow(value("ACTIVE"), rows.get(1)),
                new ItemClassRepository.PreviewRow(empty, null)));

        assertEquals(List.of(ItemClassResponse.from(empty, List.of()), ItemClassResponse.from(value("ACTIVE"), rows)),
                service.findByIds(1L, ids));
        verify(classes).findPreviewRows(1L, ids);
        verifyNoMoreInteractions(classes, options);
    }

    @Test
    void rejectsInvalidBatchesAndMissingClasses() {
        for (var ids : List.of(List.<Long>of(), List.of(0L), List.of(7L, 7L),
                java.util.stream.LongStream.rangeClosed(1, 101).boxed().toList())) {
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.findByIds(1L, ids)).getStatusCode());
        }
        verifyNoInteractions(classes);
        var ids = List.of(7L, 8L);
        when(classes.findPreviewRows(1L, ids)).thenReturn(List.of(new ItemClassRepository.PreviewRow(value("ACTIVE"), null)));
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.findByIds(1L, ids)).getStatusCode());
        verifyNoInteractions(options);
    }

    @Test
    void checksItemsInOneCatalogQueryAndSavesOptions() {
        var first = item(null, 10L);
        var second = item(null, 11L);
        when(options.countSelectableItems(1L, Set.of(10L, 11L))).thenReturn(2);
        var saved = service.create(1L, create(ItemClassType.ITEM, first, second));
        assertEquals(7L, saved.id());
        verify(classes).create(new ItemClass(null, 1L, "TOP", "Topping", ItemClassType.ITEM,
                null, "ACTIVE", null, null, null));
        verify(options).countSelectableItems(1L, Set.of(10L, 11L));
        verify(options).create(1L, 7L, first);
        verify(options).create(1L, 7L, second);
    }

    @Test
    void remarksDoNotRequireItemLookup() {
        var row = remark("  No Sugar ");
        service.create(1L, create(ItemClassType.REMARK, row));
        verify(options).create(1L, 7L, remark("No Sugar"));
        verify(options, never()).countSelectableItems(any(), any());
    }

    @Test
    void rejectsWrongTypesDuplicateSourcesAndClientSuppliedIdsBeforeWriting() {
        var row = item(null, 10L);
        for (var request : List.of(create(ItemClassType.ITEM, remark("Sugar")),
                create(ItemClassType.REMARK, row), create(ItemClassType.ITEM, row, row),
                create(ItemClassType.REMARK, remark(" Sugar "), remark("sugar")),
                create(ItemClassType.ITEM, item(8L, 10L)))) {
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.create(1L, request)).getStatusCode());
        }
        verify(classes, never()).create(any());
        verifyNoInteractions(options);
    }

    @Test
    void rejectsMissingOrIneligibleItemsAndInactiveCatalogs() {
        var request = create(ItemClassType.ITEM, item(null, 10L), item(null, 11L));
        when(options.countSelectableItems(1L, Set.of(10L, 11L))).thenReturn(1);
        assertThrows(ResponseStatusException.class, () -> service.create(1L, request));
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.create(2L, request)).getStatusCode());
        verify(classes, never()).create(any());
    }

    @Test
    void duplicateRequestReturnsConflict() {
        when(classes.create(any())).thenThrow(new DuplicateKeyException("duplicate"));
        assertEquals(HttpStatus.CONFLICT, assertThrows(ResponseStatusException.class,
                () -> service.create(1L, create(ItemClassType.REMARK, remark("Sugar")))).getStatusCode());
        verify(options, never()).create(any(), any(), any());
    }

    @Test
    void addingAnItemRechecksTheGraphAfterTheOptionWrite() {
        var row = item(null, 10L);
        when(options.countSelectableItems(1L, Set.of(10L))).thenReturn(1);
        service.update(1L, 7L, update(row));
        var order = inOrder(options, assignments);
        order.verify(options).create(1L, 7L, row);
        order.verify(assignments).afterClassUpdate(1L, 7L, true);
    }

    @Test
    void updatesRetainedOptionsAndDeletesOnlyRemovedOnes() {
        when(options.findByClassId(1L, 7L)).thenReturn(List.of(
                existing(8L, 10L, "ACTIVE"), existing(9L, 11L, "ACTIVE")));
        var retained = item(8L, 10L);
        service.update(1L, 7L, update(retained));
        verify(classes).update(value("INACTIVE"));
        verify(options).update(1L, 7L, retained);
        verify(options).delete(1L, 7L, 9L);
        verify(options, never()).delete(1L, 7L, 8L);
        verify(options, never()).countSelectableItems(any(), any());
    }

    @Test
    void preventsInvalidReactivationForeignIdsAndDuplicateIds() {
        when(options.findByClassId(1L, 7L)).thenReturn(List.of(existing(8L, 10L, "INACTIVE")));
        var row = item(8L, 10L);
        assertThrows(ResponseStatusException.class, () -> service.update(1L, 7L, update(row)));
        verify(options).countSelectableItems(1L, Set.of(10L));
        assertThrows(ResponseStatusException.class, () -> service.update(1L, 7L, update(item(99L, 10L))));
        assertThrows(ResponseStatusException.class, () -> service.update(1L, 7L, update(row, item(8L, 11L))));
        verify(classes, never()).update(any());
    }

    @Test
    void reactivatingClassAlsoRechecksChooserPricing() {
        when(classes.findById(1L, 7L)).thenReturn(Optional.of(value("INACTIVE")));
        when(options.findByClassId(1L, 7L)).thenReturn(List.of(existing(8L, 10L, "ACTIVE")));
        when(options.countSelectableItems(1L, Set.of(10L))).thenReturn(1);
        service.update(1L, 7L, new UpdateItemClassRequest("TOP", "Topping", ItemClassType.ITEM, null,
                "ACTIVE", List.of(item(8L, 10L))));
        verify(assignments).afterClassUpdate(1L, 7L, true);
    }

    @Test
    void reactivatingClassRechecksItsActiveProducts() {
        when(classes.findById(1L, 7L)).thenReturn(Optional.of(value("INACTIVE")));
        when(options.findByClassId(1L, 7L)).thenReturn(List.of(existing(8L, 10L, "ACTIVE")));
        var request = new UpdateItemClassRequest("TOP", "Topping", ItemClassType.ITEM, null,
                "ACTIVE", List.of(item(8L, 10L)));
        assertThrows(ResponseStatusException.class, () -> service.update(1L, 7L, request));
        verify(options).countSelectableItems(1L, Set.of(10L));
        verify(classes, never()).update(any());
    }

    @Test
    void softDeleteRequiresInactiveUnassignedClassAndRejectsRepeat() {
        assertThrows(ResponseStatusException.class, () -> service.delete(1L, 7L));
        when(classes.findById(1L, 7L)).thenReturn(Optional.of(value("INACTIVE")));
        when(classes.hasAssignments(1L, 7L)).thenReturn(true, false);
        assertThrows(ResponseStatusException.class, () -> service.delete(1L, 7L));
        verify(classes, never()).softDelete(any(), any());
        when(classes.softDelete(1L, 7L)).thenReturn(1);
        service.delete(1L, 7L);
        when(classes.findById(1L, 7L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.delete(1L, 7L)).getStatusCode());
        verify(classes).softDelete(1L, 7L);
    }
}
