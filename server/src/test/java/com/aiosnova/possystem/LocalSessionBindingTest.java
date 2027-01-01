package com.aiosnova.possystem;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.ResourcePropertySource;
import static org.junit.jupiter.api.Assertions.*;

class LocalSessionBindingTest {
    @Test void verifyDriverOptionsWithoutConnecting() throws Exception {
        var profile = new ResourcePropertySource(new ClassPathResource("application-database.properties"));
        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class))
                .withInitializer(ctx -> ctx.getEnvironment().getPropertySources().addLast(profile))
                .withPropertyValues("DB_URL=jdbc:mysql://127.0.0.1:1/offline", "DB_USERNAME=test", "DB_PASSWORD=test")
                .run(ctx -> {
                    var ds = ctx.getBean(HikariDataSource.class);
                    var properties = ds.getDataSourceProperties();
                    assertEquals("true", properties.getProperty("useLocalSessionState"));
                    assertFalse(properties.containsKey("elideSetAutoCommits"));
                    assertFalse(properties.containsKey("readOnlyPropagatesToServer"));
                    assertFalse(ds.isRunning());
                });
    }
}
