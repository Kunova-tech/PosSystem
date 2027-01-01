package com.aiosnova.possystem.category;

import org.springframework.context.annotation.Profile;

import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@Service
public class CategoryService {
    private final CategoryRepository repository;

    public CategoryService(CategoryRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public List<Category> findAll(Long catalogId) {
        validateId(catalogId, "Catalog ID");

        return repository.findAllByCatalogId(catalogId);
    }

    @Transactional(readOnly = true)
    public List<Category> findItemCategories(Long catalogId) {
        return repository.findItemCategories(catalogId);
    }

    @Transactional(readOnly = true)
    public Category findById(Long catalogId, Long id) {
        validateId(catalogId, "Catalog ID");
        validateId(id, "Category ID");

        return repository.findById(catalogId, id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Category not found."));
    }

    @Transactional
    public Category create(Long catalogId, CreateCategoryRequest request) {
        validateId(catalogId, "Catalog ID");
        // Share the catalog lock with updates so adding a child and deactivating
        // its parent cannot both pass validation concurrently.
        requireActiveCatalog(catalogId);
        Long parentId = request.parentId();
        validateParent(catalogId, null, parentId);

        Category category = new Category(
                null,
                catalogId,
                parentId,
                request.code().trim(),
                request.name().trim(),
                request.description(),
                request.itemPrefix() == null
                        ? null
                        : request.itemPrefix().trim(),
                repository.nextDisplayOrder(catalogId, parentId),
                "ACTIVE",
                null,
                null);

        try {
            Long id = repository.create(category);
            return findById(catalogId, id);
        } catch (DuplicateKeyException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Category code already exists in this catalog");
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "Category could not be saved. Check its parent category.");
        }
    }

    private void validateId(Long id, String fieldName) {
        if (id == null || id <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    fieldName + " must be a positive number.");
        }
    }

    private void requireActiveCatalog(Long catalogId) {
        if (!repository.lockActiveCatalog(catalogId)) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Active catalog not found.");
        }
    }

    private void validateParent(
            Long catalogId,
            Long categoryId,
            Long parentId) {

        Set<Long> visited = new HashSet<>();
        Long currentParentId = parentId;

        while (currentParentId != null) {
            validateId(currentParentId, "Parent category ID");

            if (Objects.equals(categoryId, currentParentId)) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "A category cannot be placed inside itself "
                                + "or one of its descendants.");
            }

            if (!visited.add(currentParentId)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "The existing category hierarchy contains a cycle.");
            }

            Category parent = repository
                    .findById(catalogId, currentParentId)
                    .orElseThrow(() -> new ResponseStatusException(
                            HttpStatus.BAD_REQUEST,
                            "Parent category does not exist in this catalog."));

            if (!"ACTIVE".equals(parent.status())) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Select an active parent category. Its ancestors must also be active.");
            }

            currentParentId = parent.parentId();
        }
    }

    @Transactional
    public Category update(
            Long catalogId,
            Long id,
            UpdateCategoryRequest request) {
        validateId(catalogId, "Catalog ID");
        validateId(id, "Category ID");

        requireActiveCatalog(catalogId);

        Category current = findById(catalogId, id);
        if ("INACTIVE".equals(request.status())
                && repository.hasChildren(catalogId, id)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Move or delete the subcategories before "
                            + "making this category inactive.");
        }

        validateParent(catalogId, id, request.parentId());

        int displayOrder = Objects.equals(
                current.parentId(),
                request.parentId())
                        ? current.displayOrder()
                        : repository.nextDisplayOrder(
                                catalogId,
                                request.parentId());

        Category updated = new Category(
                id,
                catalogId,
                request.parentId(),
                request.code().trim(),
                request.name().trim(),
                request.description(),
                request.itemPrefix() == null
                        ? null
                        : request.itemPrefix().trim(),
                displayOrder,
                request.status(),
                current.createdAt(),
                current.updatedAt());

        try {
            repository.update(updated);
            return findById(catalogId, id);
        } catch (DuplicateKeyException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Category code already exists in this catalog.");
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Category could not be updated. Check its parent.");
        }
    }

    @Transactional
    public void delete(Long catalogId, Long id) {
        validateId(catalogId, "Catalog ID");
        validateId(id, "Category ID");

        requireActiveCatalog(catalogId);

        Category category = findById(catalogId, id);

        if (!"INACTIVE".equals(category.status())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Deactivate the category before deleting it.");
        }

        if (repository.hasChildren(catalogId, id)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Move or delete the subcategories before"
                            + "deleting this category.");
        }

        try {
            int deleted = repository.delete(catalogId, id);

            if (deleted == 0) {
                throw new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Category not found.");
            }
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "This category is stil referenced by other records "
                            + "and cannot be deleted.");
        }
    }

    @Transactional
    public List<Category> reorder(
            Long catalogId,
            ReorderCategoriesRequest request) {
        validateId(catalogId, "Catalog ID");
        requireActiveCatalog(catalogId);

        Long parentId = request.parentId();

        if (parentId != null) {
            validateId(parentId, "Parent category ID");
            findById(catalogId, parentId);
        }

        List<Long> orderedIds = request.orderedIds();
        Set<Long> requestedIds = new HashSet<>(orderedIds);

        if (requestedIds.size() != orderedIds.size()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Category IDs must not contain duplicates.");
        }

        List<Long> existingIds = repository.findSiblingIds(catalogId, parentId);

        if (!requestedIds.equals(new HashSet<>(existingIds))) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "The category list change and contains invalid IDs"
                            + "Refresh and submit the complete sibling list.");
        }
        for (int position = 0; position < orderedIds.size(); position++) {
            repository.updateDisplayOrder(
                    catalogId,
                    parentId,
                    orderedIds.get(position),
                    position);
        }

        return repository.findAllByCatalogId(catalogId);
    }
}
