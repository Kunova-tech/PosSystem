package com.aiosnova.possystem;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.category.CategoryService;
import com.aiosnova.possystem.category.CreateCategoryRequest;
import com.aiosnova.possystem.category.UpdateCategoryRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CategoryServiceTest {
    private CategoryRepository repository;
    private CategoryService service;

    private Category category(Long id, Long parentId, String status) {
        return new Category(id, 1L, parentId, "CAT-" + id, "Category", null,
                null, 0, status, null, null);
    }

    @BeforeEach
    void setUp() {
        repository = mock(CategoryRepository.class);
        service = new CategoryService(repository);
        when(repository.lockActiveCatalog(1L)).thenReturn(true);
        when(repository.findById(1L, 2L)).thenReturn(Optional.of(category(2L, null, "INACTIVE")));
        when(repository.findById(1L, 3L)).thenReturn(Optional.of(category(3L, null, "ACTIVE")));
    }

    @Test
    void createRejectsInactiveParentBeforeInserting() {
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L,
                new CreateCategoryRequest("NEW", "New category", null, null, 2L)));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(repository, never()).create(any());
    }

    @Test
    void moveRejectsInactiveParentBeforeUpdating() {
        var error = assertThrows(ResponseStatusException.class, () -> service.update(1L, 3L,
                new UpdateCategoryRequest("MOVE", "Moved category", null, null, 2L, "ACTIVE")));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(repository, never()).update(any());
    }

    @Test
    void createRejectsInactiveAncestorInLegacyHierarchy() {
        when(repository.findById(1L, 4L)).thenReturn(Optional.of(category(4L, 2L, "ACTIVE")));
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L,
                new CreateCategoryRequest("NEW", "New category", null, null, 4L)));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(repository, never()).create(any());
    }

    @Test
    void createUnderActiveParentLocksCatalogBeforeCheckingParent() {
        when(repository.create(any())).thenReturn(5L);
        when(repository.findById(1L, 5L)).thenReturn(Optional.of(category(5L, 3L, "ACTIVE")));
        assertEquals(3L, service.create(1L,
                new CreateCategoryRequest("NEW", "New category", null, null, 3L)).parentId());
        var calls = inOrder(repository);
        calls.verify(repository).lockActiveCatalog(1L);
        calls.verify(repository).findById(1L, 3L);
        calls.verify(repository).create(any());
    }

    @Test
    void updateCanMoveCategoryToTopLevel() {
        assertEquals(3L, service.update(1L, 3L,
                new UpdateCategoryRequest("ROOT", "Root category", null, null, null, "ACTIVE")).id());
        verify(repository).update(any());
    }

    @Test
    void parentFromAnotherCatalogIsRejectedBeforeInserting() {
        when(repository.findById(2L, 9L)).thenReturn(Optional.of(
                new Category(9L, 2L, null, "OTHER", "Other catalog", null, null, 0, "ACTIVE", null, null)));
        when(repository.findById(1L, 9L)).thenReturn(Optional.empty());
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L,
                new CreateCategoryRequest("NEW", "New category", null, null, 9L)));
        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        verify(repository).findById(1L, 9L);
        verify(repository, never()).findById(2L, 9L);
        verify(repository, never()).create(any());
    }

    @Test
    void inactiveCatalogCannotCreateCategories() {
        when(repository.lockActiveCatalog(1L)).thenReturn(false);
        var error = assertThrows(ResponseStatusException.class, () -> service.create(1L,
                new CreateCategoryRequest("NEW", "New category", null, null, null)));
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        verify(repository, never()).create(any());
    }

    @Test
    void parentWithChildrenStillCannotBeDeactivated() {
        when(repository.hasChildren(1L, 3L)).thenReturn(true);
        var error = assertThrows(ResponseStatusException.class, () -> service.update(1L, 3L,
                new UpdateCategoryRequest("PARENT", "Parent category", null, null, null, "INACTIVE")));
        assertEquals(HttpStatus.CONFLICT, error.getStatusCode());
        verify(repository, never()).update(any());
    }
}
