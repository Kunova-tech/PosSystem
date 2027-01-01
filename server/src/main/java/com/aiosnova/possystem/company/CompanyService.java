package com.aiosnova.possystem.company;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.List;
import java.util.Objects;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.context.annotation.Profile;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@Service
public class CompanyService {

    private final CompanyRepository repository;

    public CompanyService(CompanyRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public CompanyProfile getProfile(Long companyId) {
        return repository.findProfile(companyId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Company not found."));
    }

    @Transactional
    public CompanyProfile saveProfile(Long companyId, CompanyProfile profile) {
        validateLogo(profile.logo());
        repository.updateProfile(companyId, profile);
        return getProfile(companyId);
    }

    private static void validateLogo(String logo) {
        if (logo == null) return;
        String format;
        if (logo.startsWith("data:image/png;base64,")) {
            format = "png";
        } else if (logo.startsWith("data:image/jpeg;base64,")) {
            format = "jpeg";
        } else {
            throw invalidLogo();
        }

        try {
            byte[] bytes = Base64.getDecoder().decode(logo.substring(logo.indexOf(',') + 1));
            if (bytes.length > CompanyProfile.MAX_LOGO_BYTES) throw invalidLogo();
            try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
                var readers = ImageIO.getImageReaders(input);
                if (!readers.hasNext()) throw invalidLogo();
                var reader = readers.next();
                try {
                    reader.setInput(input);
                    if (!format.equalsIgnoreCase(reader.getFormatName()) || reader.getWidth(0) > 2048
                            || reader.getHeight(0) > 2048 || reader.read(0) == null) throw invalidLogo();
                } finally {
                    reader.dispose();
                }
            }
        } catch (IOException | IllegalArgumentException failure) {
            throw invalidLogo();
        }
    }

    private static ResponseStatusException invalidLogo() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Logo must be a PNG or JPEG up to 512 KB and 2048 × 2048 pixels.");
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
