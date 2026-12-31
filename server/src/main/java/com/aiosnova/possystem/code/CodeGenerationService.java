package com.aiosnova.possystem.code;

import com.aiosnova.possystem.category.Category;
import com.aiosnova.possystem.category.CategoryRepository;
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

    public CodeGenerationService(
            CategoryRepository categories,
            ItemRepository items) {
        this.categories = categories;
        this.items = items;
    }

    @Transactional(readOnly = true)
    public GeneratedCodeResponse generateCategoryCode(Long catalogId) {
        validateCatalogId(catalogId);
        return generate(catalogId, "CATEGORY", "");
    }

    @Transactional(readOnly = true)
    public GeneratedCodeResponse generateItemCode(
            Long catalogId,
            Long categoryId) {
        return generateItemCode(catalogId, categoryId, false);
    }

    @Transactional(readOnly = true)
    public GeneratedCodeResponse generateCentralItemCode(Long catalogId, Long categoryId) {
        return generateItemCode(catalogId, categoryId, true);
    }

    private GeneratedCodeResponse generateItemCode(Long catalogId, Long categoryId, boolean central) {
        validateCatalogId(catalogId);

        String prefix = "";

        if (categoryId != null) {
            if (categoryId <= 0) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Invalid category ID.");
            }

            Category category = (central ? categories.findSharedById(categoryId) : categories.findById(catalogId, categoryId))
                    .orElseThrow(() -> new ResponseStatusException(
                            HttpStatus.BAD_REQUEST,
                            "Select a category from this catalog."));

            if (!"ACTIVE".equals(category.status())) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Select an active category.");
            }

            prefix = category.itemPrefix() == null
                    ? ""
                    : category.itemPrefix().trim();

            if (!prefix.isEmpty() && !prefix.endsWith("-")) {
                prefix += "-";
            }
        }

        return generate(catalogId, "ITEM", prefix);
    }

    private void validateCatalogId(Long catalogId) {
        if (catalogId == null || catalogId <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Invalid catalog ID.");
        }
    }

    private GeneratedCodeResponse generate(
            Long catalogId,
            String type,
            String prefix) {
        long number;

        try {
            number = ("CATEGORY".equals(type)
                    ? categories.highestNumericCode(catalogId)
                    : items.highestNumericCode(catalogId, prefix))
                    .longValueExact();
        } catch (ArithmeticException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "The code sequence is exhausted.");
        }

        // Preview only: saving enforces uniqueness if users receive the same code.
        while (true) {
            try {
                number = Math.incrementExact(number);
            } catch (ArithmeticException exception) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "The code sequence is exhausted.");
            }

            String code = prefix
                    + String.format(Locale.ROOT, "%03d", number);

            boolean used = "CATEGORY".equals(type)
                    ? categories.codeExists(catalogId, code)
                    : items.codeExists(catalogId, code);

            if (!used) {
                return new GeneratedCodeResponse(code);
            }
        }
    }
}