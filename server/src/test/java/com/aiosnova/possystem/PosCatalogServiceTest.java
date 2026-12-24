package com.aiosnova.possystem;

import com.aiosnova.possystem.catalog.PosCatalog;
import com.aiosnova.possystem.catalog.PosCatalogRepository;
import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PosCatalogServiceTest {
    @Test
    void catalogIdResolvesItsOwnerAndRejectsMissingCatalogs() {
        var repository = mock(PosCatalogRepository.class);
        var service = new PosCatalogService(repository);
        when(repository.findActiveById(101L)).thenReturn(Optional.of(new PosCatalog(101L, 7L, null)));
        when(repository.findActiveById(202L)).thenReturn(Optional.of(new PosCatalog(202L, null, 8L)));
        when(repository.findActiveById(303L)).thenReturn(Optional.empty());
        assertEquals(new PosCatalog(101L, 7L, null), service.findById(101L));
        assertEquals(new PosCatalog(202L, null, 8L), service.findById(202L));
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.findById(303L)).getStatusCode());
    }

    @Test
    void companyAndGroupWithTheSameIdResolveToIndependentCatalogs() {
        var repository = mock(PosCatalogRepository.class);
        var service = new PosCatalogService(repository);
        when(repository.findActiveByCompanyId(1L)).thenReturn(Optional.of(new PosCatalog(101L, 1L, null)));
        when(repository.findActiveByGroupId(1L)).thenReturn(Optional.of(new PosCatalog(202L, null, 1L)));

        assertEquals(new PosCatalog(101L, 1L, null), service.findForCompany(1L));
        assertEquals(new PosCatalog(202L, null, 1L), service.findForGroup(1L));
    }

    @Test
    void invalidOwnerIdsAreRejectedBeforeQueryingTheRepository() {
        var repository = mock(PosCatalogRepository.class);
        var service = new PosCatalogService(repository);
        for (Long id : new Long[]{null, 0L, -1L}) {
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.findById(id)).getStatusCode());
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.findForCompany(id)).getStatusCode());
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.findForGroup(id)).getStatusCode());
        }
        verifyNoInteractions(repository);
    }

    @Test
    void missingOrInactiveOwnersDoNotResolveToAnotherCatalog() {
        var repository = mock(PosCatalogRepository.class);
        var service = new PosCatalogService(repository);
        when(repository.findActiveByCompanyId(1L)).thenReturn(Optional.empty());
        when(repository.findActiveByGroupId(1L)).thenReturn(Optional.empty());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.findForCompany(1L)).getStatusCode());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> service.findForGroup(1L)).getStatusCode());
    }
}
