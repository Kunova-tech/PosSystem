package com.aiosnova.possystem.catalog;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@Profile("database")
@RestController
public class PosCatalogController {

    private final PosCatalogService service;

    public PosCatalogController(PosCatalogService service) {
        this.service = service;
    }

    @GetMapping("/api/companies/{companyId}/pos-catalog")
    public PosCatalog findForCompany(
            @PathVariable("companyId") Long companyId) {
        return service.findForCompany(companyId);
    }

    @GetMapping("/api/pos-catalogs/{catalogId}")
    public PosCatalog findById(@PathVariable("catalogId") Long catalogId) {
        return service.findById(catalogId);
    }

    @GetMapping("/api/groups/{groupId}/pos-catalog")
    public PosCatalog findForGroup(
            @PathVariable("groupId") Long groupId) {
        return service.findForGroup(groupId);
    }
}
