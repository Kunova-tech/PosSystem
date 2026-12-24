package com.aiosnova.possystem.catalog;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@Service
public class PosCatalogService {

    private final PosCatalogRepository repository;

    public PosCatalogService(PosCatalogRepository repository){
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public PosCatalog findForCompany(Long companyId){
        validateId(companyId, "Company ID");

        return repository.findActiveByCompanyId(companyId)
                .orElseThrow(() -> new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Active company catalog not found."
                ));
    }

    @Transactional(readOnly = true)
    public PosCatalog findById(Long catalogId) {
        validateId(catalogId, "Catalog ID");
        return repository.findActiveById(catalogId)
                .orElseThrow(() -> new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "Active POS catalog not found."));
    }

    @Transactional(readOnly = true)
    public PosCatalog findForGroup(Long groupId) {
        validateId(groupId, "Group ID");

        return repository.findActiveByGroupId(groupId)
                .orElseThrow(() -> new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Active group catalog not found."
                ));
    }

    private void validateId(Long id, String field){
        if(id == null || id <= 0){
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                field + " must be a positive number."
            );
        }
    }
}
