package com.aiosnova.possystem.category;

import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Profile("database")
@Service
@Transactional(readOnly = true)
public class CategoryReadService {
    private final PosCatalogService catalogs;
    private final CategoryService service;

    public CategoryReadService(PosCatalogService catalogs, CategoryService service) {
        this.catalogs = catalogs;
        this.service = service;
    }

    public List<Category> findAllForCompany(Long companyId) {
        return service.findAll(catalogs.findForCompany(companyId).id());
    }

    public Category findByIdForCompany(Long companyId, Long id) {
        return service.findById(catalogs.findForCompany(companyId).id(), id);
    }

    public List<Category> findAllForGroup(Long groupId) {
        return service.findAll(catalogs.findForGroup(groupId).id());
    }

    public Category findByIdForGroup(Long groupId, Long id) {
        return service.findById(catalogs.findForGroup(groupId).id(), id);
    }
}
