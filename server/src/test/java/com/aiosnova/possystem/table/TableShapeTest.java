package com.aiosnova.possystem.table;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TableShapeTest {
    @Test
    void legacyRequestsDefaultToSquare() {
        assertEquals(TableShape.SQUARE,
                new DiningTableController.TableRequest("A1", 4, "ACTIVE", null).shape());
    }

    @Test
    void savingAndStatusChangesPersistRoundShapeWithinTheCatalog() {
        var jdbc = mock(JdbcTemplate.class);
        var service = spy(new DiningTableService(jdbc));
        doReturn(new DiningTableService.DiningTable(7L, "A1", 4, "ACTIVE", TableShape.ROUND))
                .when(service).find(1L, 7L);
        service.save(1L, 7L, new DiningTableController.TableRequest("A1", 4, "INACTIVE", TableShape.ROUND));
        verify(jdbc).update("UPDATE dining_tables SET name = ?, seats = ?, status = ?, shape = ? WHERE catalog_id = ? AND id = ?",
                "A1", 4, "INACTIVE", "ROUND", 1L, 7L);
    }

    @Test
    void inactiveTableShapeCannotBeChangedBeforeActivation() {
        var jdbc = mock(JdbcTemplate.class);
        var service = spy(new DiningTableService(jdbc));
        doReturn(new DiningTableService.DiningTable(7L, "A1", 4, "INACTIVE", TableShape.ROUND))
                .when(service).find(1L, 7L);
        var error = assertThrows(ResponseStatusException.class, () -> service.save(1L, 7L,
                new DiningTableController.TableRequest("A1", 4, "INACTIVE", TableShape.SQUARE)));
        assertEquals(409, error.getStatusCode().value());
        verifyNoInteractions(jdbc);
    }

    @Test
    void deletingATableReferencedByAnOrderReturnsAHistoryConflict() {
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.update("DELETE FROM dining_tables WHERE catalog_id = ? AND id = ? AND status = 'INACTIVE'", 1L, 7L))
                .thenThrow(new DataIntegrityViolationException("Order references this table"));
        var service = new DiningTableService(jdbc);
        var controller = new DiningTableController(service, null);
        var failure = assertThrows(DiningTableService.TableConflict.class, () -> service.delete(1L, 7L));
        var response = controller.tableConflict(failure);
        assertEquals(409, response.getStatusCode().value());
        assertEquals("TABLE_HAS_TRANSACTION_HISTORY", response.getBody().get("message"));
    }
}
