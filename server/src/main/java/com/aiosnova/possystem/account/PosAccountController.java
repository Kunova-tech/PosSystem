package com.aiosnova.possystem.account;
import com.aiosnova.possystem.catalog.PosCatalogService;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;

@RestController
@Profile("database")
@RequestMapping("/api/{ownerType:companies|groups}/{ownerId}/pos-accounts")
public class PosAccountController {
    private final PosAccountService accounts;
    private final PosCatalogService catalogs;
    public PosAccountController(PosAccountService accounts, PosCatalogService catalogs) { this.accounts = accounts; this.catalogs = catalogs; }
    private Long catalog(String type, Long ownerId) { return ("companies".equals(type) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id(); }
    @GetMapping
    public ResponseEntity<List<PosAccountService.Account>> list(@PathVariable String ownerType, @PathVariable Long ownerId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(accounts.list(catalog(ownerType, ownerId)));
    }
    @PostMapping
    public PosAccountService.Account create(@PathVariable String ownerType, @PathVariable Long ownerId, @RequestBody PosAccountService.Draft draft) {
        return accounts.save(catalog(ownerType, ownerId), null, draft);
    }
    @PutMapping("/{id}")
    public PosAccountService.Account update(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id, @RequestBody PosAccountService.Draft draft) {
        return accounts.save(catalog(ownerType, ownerId), id, draft);
    }
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id) { accounts.delete(catalog(ownerType, ownerId), id); }
    @GetMapping("/{id}/grants")
    public List<PosAccountService.Grant> grants(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id) { return accounts.grants(catalog(ownerType, ownerId), id); }
    public record GrantRequest(boolean granted, String status) {}
    public record GrantsRequest(List<PosAccountService.GrantChange> changes) {}
    @PutMapping("/{id}/grants")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void updateGrants(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id, @RequestBody GrantsRequest draft) {
        accounts.updateGrants(catalog(ownerType, ownerId), id, draft.changes());
    }
    @PutMapping("/{id}/grants/{targetType:companies|groups}/{targetId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void grant(@PathVariable String ownerType, @PathVariable Long ownerId, @PathVariable Long id, @PathVariable String targetType, @PathVariable Long targetId, @RequestBody GrantRequest draft) {
        accounts.grant(catalog(ownerType, ownerId), id, catalog(targetType, targetId), draft.granted(), draft.status());
    }
}
