package com.aiosnova.possystem.itemclass;

import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Profile("database")
@Service
@Transactional(readOnly = true)
public class ItemClassReadService {
    private final PosCatalogService catalogs;
    private final ItemClassService service;

    public ItemClassReadService(PosCatalogService catalogs, ItemClassService service) {
        this.catalogs = catalogs;
        this.service = service;
    }

    public List<ItemClassSummary> findAllForCompany(Long companyId) {
        return service.findAll(catalogs.findForCompany(companyId).id());
    }

    public List<SelectableItem> findSelectableItemsForCompany(Long companyId) {
        return service.findSelectableItems(catalogs.findForCompany(companyId).id());
    }

    public List<ItemClassResponse> findByIdsForCompany(Long companyId, List<Long> ids) {
        return service.findByIds(catalogs.findForCompany(companyId).id(), ids);
    }

    public ItemClassResponse findByIdForCompany(Long companyId, Long id) {
        return service.findById(catalogs.findForCompany(companyId).id(), id);
    }

    public List<ItemClassSummary> findAllForGroup(Long groupId) {
        return service.findAll(catalogs.findForGroup(groupId).id());
    }

    public List<SelectableItem> findSelectableItemsForGroup(Long groupId) {
        return service.findSelectableItems(catalogs.findForGroup(groupId).id());
    }

    public List<ItemClassResponse> findByIdsForGroup(Long groupId, List<Long> ids) {
        return service.findByIds(catalogs.findForGroup(groupId).id(), ids);
    }

    public ItemClassResponse findByIdForGroup(Long groupId, Long id) {
        return service.findById(catalogs.findForGroup(groupId).id(), id);
    }
}
