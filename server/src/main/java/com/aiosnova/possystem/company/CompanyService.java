package com.aiosnova.possystem.company;

import java.util.List;
import java.util.Objects;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.context.annotation.Profile;

@Profile("database")
@Service
public class CompanyService {

    private final CompanyRepository repository;

    public CompanyService(CompanyRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public PickerResponse getPickerData() {
        var companies = repository.findActiveCompanies();
        var groups = repository.findActiveGroups();

        var companyResponses = companies.stream()
                .map(company -> new CompanyResponse(
                        company.id().toString(),
                        company.code(),
                        company.name()
                ))
                .toList();

        var groupResponses = groups.stream()
                .map(group -> new GroupResponse(
                        "group-" + group.id(),
                        group.name(),
                        companies.stream()
                                .filter(company -> Objects.equals(
                                        company.groupId(),
                                        group.id()
                                ))
                                .map(company -> company.id().toString())
                                .toList()
                ))
                .toList();

        return new PickerResponse(
                companyResponses,
                groupResponses
        );
    }

    public record PickerResponse(
            List<CompanyResponse> companies,
            List<GroupResponse> groups
    ) {
    }

    public record CompanyResponse(
            String id,
            String code,
            String name
    ) {
    }

    public record GroupResponse(
            String id,
            String name,
            List<String> companyIds
    ) {
    }
}
