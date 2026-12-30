package com.aiosnova.possystem;

import com.aiosnova.possystem.catalog.PosEntryController;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class PosEntryControllerTest {
    @Test
    void configuredCatalogOverridesCompanySelectionAndChecksCredentials() {
        var controller = new PosEntryController("", "", "2");
        var accounts = org.mockito.Mockito.mock(com.aiosnova.possystem.account.PosAccountService.class);
        org.springframework.test.util.ReflectionTestUtils.setField(controller, "accounts", accounts);
        var access = new com.aiosnova.possystem.account.PosAccountService.Access(7L, "Alice", 2L, 20L, null, java.util.List.of());
        org.mockito.Mockito.when(accounts.authenticateRuntime("alice", "password-123", 2L)).thenReturn(access);
        assertEquals(2L, controller.login(new PosEntryController.LoginRequest("alice", "password-123")).getBody().catalogId());
        assertEquals(2L, controller.login(new PosEntryController.LoginRequest("alice", "password-123", 99L)).getBody().catalogId());
        org.mockito.Mockito.when(accounts.authenticateRuntime("alice", "password-123", 2L))
            .thenThrow(new ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED));
        assertEquals(401, assertThrows(ResponseStatusException.class,
            () -> controller.login(new PosEntryController.LoginRequest("alice", "password-123"))).getStatusCode().value());
    }

    @Test
    void invalidConfiguredCatalogDoesNotFallBackToAccountChoices() {
        var controller = new PosEntryController("", "", "bad");
        var accounts = org.mockito.Mockito.mock(com.aiosnova.possystem.account.PosAccountService.class);
        org.springframework.test.util.ReflectionTestUtils.setField(controller, "accounts", accounts);
        assertEquals(503, assertThrows(ResponseStatusException.class,
            () -> controller.login(new PosEntryController.LoginRequest("alice", "password-123", 2L))).getStatusCode().value());
        org.mockito.Mockito.verifyNoInteractions(accounts);
    }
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
