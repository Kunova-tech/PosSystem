package com.aiosnova.possystem.category;

import org.springframework.context.annotation.Profile;

import java.util.List;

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
    public Category create(Long companyId, CreateCategoryRequest request){
        validateId(companyId, "Company ID");

        Long parentId = request.parentId();

        if (parentId != null){
            validateId(parentId, "Parent category ID");

            if(repository.findById(companyId, parentId).isEmpty()){
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Parent category does not exist in this company");
            }
        }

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
            null
        );

        try{
            Long id = repository.create(category);
            return findById(companyId, id);
        }catch (DuplicateKeyException exception){
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Category code already exists in this company");
        }catch (DataIntegrityViolationException exception){
            throw new ResponseStatusException(
                HttpStatus.CONFLICT, "Category could not be saved. Check its parent category."
            );
        }
    }



    private void validateId(Long id, String fieldName) {
        if (id == null || id <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    fieldName + " must be a positive number.");
        }
    }
}
