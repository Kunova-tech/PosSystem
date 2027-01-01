package com.aiosnova.possystem.company;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.util.UUID;
import javax.imageio.ImageIO;

import org.h2.jdbcx.JdbcConnectionPool;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class CompanyProfileTest {
    @Test
    void eachCompanyKeepsItsOwnProfileAndPickerName() throws Exception {
        var dataSource = JdbcConnectionPool.create("jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL", "sa", "");
        try {
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/V2__create_companies_and_groups.sql"))
                    .execute(dataSource);
            var jdbc = new JdbcTemplate(dataSource);
            jdbc.update("INSERT INTO companies (id, code, name) VALUES (1, 'A', 'Alpha'), (2, 'B', 'Beta')");
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/V35__add_company_profile_fields.sql"))
                    .execute(dataSource);
            new ResourceDatabasePopulator(new ClassPathResource("db/migration/V36__company_registration_numbers.sql"))
                    .execute(dataSource);
            var service = new CompanyService(new CompanyRepository(jdbc));
            var untouched = new CompanyProfile("Beta", "", "", "", "", "", "", null);
            assertEquals(untouched, service.getProfile(2L));

            var image = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", image);
            var logo = "data:image/png;base64," + Base64.getEncoder().encodeToString(image.toByteArray());
            var profile = new CompanyProfile(" Alpha HQ ", " 12 Main St ", "+60 123456789", "contact@example.test",
                    "201901000005", "0012345-A", "B01-1234-56789012", logo);
            assertEquals(profile, service.saveProfile(1L, profile));
            assertEquals(profile, new CompanyService(new CompanyRepository(jdbc)).getProfile(1L));
            assertEquals(untouched, service.getProfile(2L));
            assertEquals("Alpha HQ", service.getPickerData().companies().getFirst().name());

            var invalid = new CompanyProfile("Bad update", "", "", "", "", "", "", "data:image/png;base64,AAAA");
            assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                    () -> service.saveProfile(1L, invalid)).getStatusCode());
            assertEquals(profile, service.getProfile(1L));

            var removedLogo = new CompanyProfile(profile.name(), profile.address(), profile.phone(), profile.email(),
                    profile.ssmRegistrationNo(), profile.oldRegistrationNo(), profile.sstRegistrationNo(), null);
            assertEquals(removedLogo, service.saveProfile(1L, removedLogo));
            assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                    () -> service.saveProfile(3L, profile)).getStatusCode());
        } finally {
            dataSource.dispose();
        }
    }
}
