package com.aiosnova.possystem;

import com.aiosnova.possystem.catalog.PosEntryController;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class PosEntryControllerTest {
    @Test
    void validLoginReturnsOnlyRuntimeCatalogAndDisablesCaching() {
        var controller = new PosEntryController("demo", "test-password", "2");
        var response = controller.login(new PosEntryController.LoginRequest("demo", "test-password"));
        assertEquals(2L, response.getBody().catalogId());
        assertEquals("no-store", response.getHeaders().getCacheControl());
    }

    @Test
    void wrongCredentialsAreRejected() {
        var controller = new PosEntryController("demo", "test-password", "2");
        var exception = assertThrows(ResponseStatusException.class,
                () -> controller.login(new PosEntryController.LoginRequest("demo", "wrong")));
        assertEquals(401, exception.getStatusCode().value());
    }

    @Test
    void missingOrInvalidConfigurationCannotLogin() {
        for (String id : new String[] { "", "bad", "0", "-1", "9007199254740992" }) {
            var controller = new PosEntryController("demo", "test-password", id);
            assertEquals(503, assertThrows(ResponseStatusException.class,
                    () -> controller.login(new PosEntryController.LoginRequest("demo", "test-password")))
                    .getStatusCode().value());
        }
        var controller = new PosEntryController("", "", "2");
        assertEquals(503, assertThrows(ResponseStatusException.class,
                () -> controller.login(new PosEntryController.LoginRequest("", "")))
                .getStatusCode().value());
    }
}
