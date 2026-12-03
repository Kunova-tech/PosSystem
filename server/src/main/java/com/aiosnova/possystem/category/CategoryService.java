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
    public List<Category> findAll(Long companyId) {
        validateId(companyId, "Company ID");

        return repository.findAllByCompanyId(companyId);
    }

    @Transactional(readOnly = true)
    public Category findById(Long companyId, Long id) {
        validateId(companyId, "Company ID");
        validateId(id, "Category ID");

        return repository.findById(companyId, id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Category not found."));
    }

    @Transactional
    public Category create(Long companyId, CreateCategoryRequest request) {
        validateId(companyId, "Company ID");
        // Share the company lock with updates so adding a child and deactivating
        // its parent cannot both pass validation concurrently.
        requireActiveCompany(companyId);
        Long parentId = request.parentId();
        validateParent(companyId, null, parentId);

        Category category = new Category(
                null,
                companyId,
                parentId,
                request.code().trim(),
                request.name().trim(),
                request.description(),
                request.itemPrefix() == null
                        ? null
                        : request.itemPrefix().trim(),
                repository.nextDisplayOrder(companyId, parentId),
                "ACTIVE",
                null,
                null);

        try {
            Long id = repository.create(category);
            return findById(companyId, id);
        } catch (DuplicateKeyException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Category code already exists in this company");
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

    private void requireActiveCompany(Long companyId) {
        if (!repository.lockCompany(companyId)) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Active company not found.");
        }
    }

    private void validateParent(
            Long companyId,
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
                    .findById(companyId, currentParentId)
                    .orElseThrow(() -> new ResponseStatusException(
                            HttpStatus.BAD_REQUEST,
                            "Parent category does not exist in this company."));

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
            Long companyId,
            Long id,
            UpdateCategoryRequest request) {
        validateId(companyId, "Company ID");
        validateId(id, "Category ID");

        requireActiveCompany(companyId);

        Category current = findById(companyId, id);
        if ("INACTIVE".equals(request.status())
                && repository.hasChildren(companyId, id)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Move or delete the subcategories before "
                            + "making this category inactive.");
        }

        validateParent(companyId, id, request.parentId());

        int displayOrder = Objects.equals(
                current.parentId(),
                request.parentId())
                        ? current.displayOrder()
                        : repository.nextDisplayOrder(
                                companyId,
                                request.parentId());

        Category updated = new Category(
                id,
                companyId,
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
            return findById(companyId, id);
        } catch (DuplicateKeyException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Category code already exists in this company.");
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Category could not be updated. Check its parent.");
        }
    }

    @Transactional
    public void delete(Long companyId, Long id) {
        validateId(companyId, "Company ID");
        validateId(id, "Category ID");

        requireActiveCompany(companyId);

        Category category = findById(companyId, id);

        if (!"INACTIVE".equals(category.status())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Deactivate the category before deleting it.");
        }

        if (repository.hasChildren(companyId, id)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Move or delete the subcategories before"
                            + "deleting this category.");
        }

        try {
            int deleted = repository.delete(companyId, id);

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
            Long companyId,
            ReorderCategoriesRequest request) {
        validateId(companyId, "Company ID");
        requireActiveCompany(companyId);

        Long parentId = request.parentId();

        if (parentId != null) {
            validateId(parentId, "Parent category ID");
            findById(companyId, parentId);
        }

        List<Long> orderedIds = request.orderedIds();
        Set<Long> requestedIds = new HashSet<>(orderedIds);

        if (requestedIds.size() != orderedIds.size()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Category IDs must not contain duplicates.");
        }

        List<Long> existingIds = repository.findSiblingIds(companyId, parentId);

        if (!requestedIds.equals(new HashSet<>(existingIds))) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "The category list change and contains invalid IDs"
                            + "Refresh and submit the complete sibling list.");
        }
        for (int position = 0; position < orderedIds.size(); position++) {
            repository.updateDisplayOrder(
                    companyId,
                    parentId,
                    orderedIds.get(position),
                    position);
        }

        return repository.findAllByCompanyId(companyId);
    }
}
