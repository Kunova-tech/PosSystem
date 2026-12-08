package com.aiosnova.possystem;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.TestExecutionListeners;
import org.springframework.test.context.support.DependencyInjectionTestExecutionListener;
import com.aiosnova.possystem.category.CategoryController;
import com.aiosnova.possystem.company.CompanyController;
import com.aiosnova.possystem.category.GroupCategoryController;
import com.aiosnova.possystem.item.GroupItemController;
import com.aiosnova.possystem.catalog.PosCatalogService;
import com.aiosnova.possystem.code.CodeGenerationController;
import com.aiosnova.possystem.code.GroupCodeGenerationController;
import com.aiosnova.possystem.core.health.HealthController;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest(properties = "spring.profiles.active=", args = "--spring.config.import=")
@TestExecutionListeners(DependencyInjectionTestExecutionListener.class)
class PosSystemApplicationTest {
    @Autowired
    private ApplicationContext context;

    @Test
    void startsWithoutDatabaseConfiguration() {
        assertNotNull(context.getBean(HealthController.class));
        assertFalse(context.containsBean("dataSource"));
        assertFalse(context.containsBean("flyway"));
        assertTrue(context.getBeansOfType(CategoryController.class).isEmpty());
        assertTrue(context.getBeansOfType(CompanyController.class).isEmpty());
        assertTrue(context.getBeansOfType(GroupCategoryController.class).isEmpty());
        assertTrue(context.getBeansOfType(GroupItemController.class).isEmpty());
        assertTrue(context.getBeansOfType(PosCatalogService.class).isEmpty());
        assertTrue(context.getBeansOfType(CodeGenerationController.class).isEmpty());
        assertTrue(context.getBeansOfType(GroupCodeGenerationController.class).isEmpty());
    }
}
