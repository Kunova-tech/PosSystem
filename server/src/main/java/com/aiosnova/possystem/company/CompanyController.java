package com.aiosnova.possystem.company;

import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.context.annotation.Profile;

@Profile("database")
@RestController
@RequestMapping("/api/companies")
public class CompanyController {

    private final CompanyService service;

    public CompanyController(CompanyService service) {
        this.service = service;
    }

    @GetMapping("/picker")
    public CompanyService.PickerResponse getPickerData() {
        return service.getPickerData();
    }

    @GetMapping("/{companyId}/profile")
    public ResponseEntity<CompanyProfile> getProfile(@PathVariable Long companyId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.getProfile(companyId));
    }

    @PutMapping("/{companyId}/profile")
    public CompanyProfile saveProfile(@PathVariable Long companyId, @Valid @RequestBody CompanyProfile profile) {
        return service.saveProfile(companyId, profile);
    }
}
