package com.aiosnova.possystem.item;

import com.aiosnova.possystem.catalog.PosCatalogService;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Profile("database")
@Service
@Transactional(readOnly = true)
public class ItemListService {
    private final PosCatalogService catalogs;
    private final ItemService items;

    public ItemListService(PosCatalogService catalogs, ItemService items) {
        this.catalogs = catalogs;
        this.items = items;
    }

    public List<ItemResponse> findAllForCompany(Long companyId) {
        return items.findAll(catalogs.findForCompany(companyId).id());
    }

    public List<ItemResponse> findAllForGroup(Long groupId) {
        return items.findAll(catalogs.findForGroup(groupId).id());
    }
}
