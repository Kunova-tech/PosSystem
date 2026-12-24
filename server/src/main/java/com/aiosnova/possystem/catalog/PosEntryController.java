package com.aiosnova.possystem.catalog;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Runtime credentials for the standalone POS demo entry. */
@RestController
public class PosEntryController {
    private final String username;
    private final String password;
    private final String catalogId;

    public PosEntryController(
            @Value("${VITE_POS_USERNAME:}") String username,
            @Value("${VITE_POS_PASSWORD:}") String password,
            @Value("${VITE_POS_CATALOG_ID:}") String catalogId) {
        this.username = username;
        this.password = password;
        this.catalogId = catalogId;
    }

    public record LoginRequest(String username, String password) {}
    public record LoginResponse(long catalogId) {}

    @PostMapping("/api/pos-entry/login")
    public ResponseEntity<LoginResponse> login(@RequestBody LoginRequest request) {
        long id;
        try {
            id = Long.parseLong(catalogId.trim());
        } catch (NumberFormatException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        if (username.isBlank() || password.isBlank() || id <= 0 || id > 9007199254740991L) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        if (!username.equals(request.username()) || !password.equals(request.password())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(new LoginResponse(id));
    }
}
