package com.aiosnova.possystem.code;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryRepository;
import com.aiosnova.possystem.company.CompanyRepository;
import com.aiosnova.possystem.item.ItemRepository;
import java.util.Locale;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Profile("database")
@Service
public class CodeGenerationService {
    private final CategoryRepository categories;
    private final ItemRepository items;
    private final CompanyRepository companies;

    public CodeGenerationService(CategoryRepository categories, ItemRepository items, CompanyRepository companies) {
        this.categories = categories;
        this.items = items;
        this.companies = companies;
    }

    @Transactional(readOnly = true)
    public GeneratedCodeResponse generateCategoryCode(Long companyId) {
        requireCompany(companyId);
        return generate(companyId, "CATEGORY", "");
    }

    @Transactional(readOnly = true)
    public GeneratedCodeResponse generateItemCode(Long companyId, Long categoryId) {
        requireCompany(companyId);
        String prefix = "";
        if (categoryId != null) {
            if (categoryId <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid category ID.");
            Category category = categories.findById(companyId, categoryId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a category from this company."));
            if (!"ACTIVE".equals(category.status())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Select an active category.");
            }
            prefix = category.itemPrefix() == null ? "" : category.itemPrefix().trim();
            if (!prefix.isEmpty() && !prefix.endsWith("-")) prefix += "-";
        }
        return generate(companyId, "ITEM", prefix);
    }

    private void requireCompany(Long companyId) {
        if (companyId == null || companyId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid company ID.");
        }
        if (!companies.existsActive(companyId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Active company not found.");
        }
    }

    private GeneratedCodeResponse generate(Long companyId, String type, String prefix) {
        long number;
        try {
            number = ("CATEGORY".equals(type)
                    ? categories.highestNumericCode(companyId) : items.highestNumericCode(companyId, prefix))
                    .longValueExact();
        } catch (ArithmeticException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The code sequence is exhausted.");
        }
        // Preview only: no number is reserved or written. Concurrent users can
        // see the same suggestion; final save enforces the unique code constraint.
        while (true) {
            try {
                number = Math.incrementExact(number);
            } catch (ArithmeticException exception) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "The code sequence is exhausted.");
            }
            String code = prefix + String.format(Locale.ROOT, "%03d", number);
            boolean used = "CATEGORY".equals(type)
                    ? categories.codeExists(companyId, code) : items.codeExists(companyId, code);
            if (!used) return new GeneratedCodeResponse(code);
        }
    }
}
