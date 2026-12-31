package com.aiosnova.possystem.catalog;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Runtime credentials for the standalone POS demo entry. */
@RestController
public class PosEntryController {
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.aiosnova.possystem.account.PosAccountService accounts;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.aiosnova.possystem.account.PosSessionService sessions;
    private final String username;
    private final String password;
    private final String catalogId;

    public PosEntryController(
            @Value("${VITE_POS_USERNAME:}") String username,
            @Value("${VITE_POS_PASSWORD:}") String password,
            @Value("${POS_CATALOG_ID:}") String catalogId) {
        this.username = username;
        this.password = password;
        this.catalogId = catalogId;
    }

    public record LoginRequest(String username, String password, Long catalogId) {
        public LoginRequest(String username, String password) { this(username, password, null); }
    }
    public record LoginResponse(Long catalogId, Long companyId, Long groupId, java.util.List<com.aiosnova.possystem.account.PosAccountService.Owner> companies, Long accountId, String name) {
        public LoginResponse(long catalogId) { this(catalogId, null, null, null, null, null); }
    }

    @PostMapping("/api/pos-entry/login")
    public ResponseEntity<LoginResponse> loginHttp(@RequestBody LoginRequest request, jakarta.servlet.http.HttpServletRequest http) {
        String origin = http.getHeader("Origin");
        if (origin != null) {
            try {
                var uri = java.net.URI.create(origin);
                String host = http.getHeader("X-Forwarded-Host");
                if (host == null) host = http.getHeader("Host");
                boolean sameHost = uri.getAuthority().equals(host);
                boolean development = ("localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost())) && uri.getPort() == 5175 && ("localhost".equals(http.getServerName()) || "127.0.0.1".equals(http.getServerName()));
                if (!sameHost && !development) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            } catch (IllegalArgumentException failure) { throw new ResponseStatusException(HttpStatus.FORBIDDEN); }
        }
        var response = login(request);
        if (sessions != null && accounts != null && response.getBody().catalogId() != null) {
            var result = response.getBody();
            return ResponseEntity.ok().headers(sessions.issue(result.accountId(), result.catalogId(), http)).cacheControl(org.springframework.http.CacheControl.noStore()).body(result);
        }
        return response;
    }
    public record SessionResponse(Long accountId, Long catalogId, String name, String ownerName) {}
    public record BrandingResponse(String restaurantName) {}

    @GetMapping("/api/pos-entry/branding")
    public ResponseEntity<BrandingResponse> branding() {
        if (accounts == null || catalogId.isBlank()) {
            return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new BrandingResponse(accounts.ownerName(configuredCatalogId())));
    }

    @org.springframework.web.bind.annotation.GetMapping("/api/pos-entry/session")
    public ResponseEntity<SessionResponse> session(jakarta.servlet.http.HttpServletRequest http) {
        if (sessions == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var actor = sessions.authenticate(http, false);
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(new SessionResponse(actor.accountId(), actor.catalogId(), actor.name(), accounts.ownerName(actor.catalogId())));
    }
    @PostMapping("/api/pos-entry/logout")
    public ResponseEntity<Void> logout(jakarta.servlet.http.HttpServletRequest http) {
        if (sessions == null) return ResponseEntity.noContent().build();
        return ResponseEntity.noContent().headers(sessions.logout(http)).build();
    }
    public ResponseEntity<LoginResponse> login(LoginRequest request) {
        if (accounts != null) {
            Long selectedCatalog = catalogId.isBlank() ? null : configuredCatalogId();
            var access = accounts.authenticateRuntime(request.username(), request.password(), selectedCatalog);
            return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore()).body(new LoginResponse(access.catalogId(), access.companyId(), access.groupId(), access.companies(), access.accountId(), access.name()));
        }
        long id = configuredCatalogId();
        if (username.isBlank() || password.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        if (!username.equals(request.username()) || !password.equals(request.password())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(new LoginResponse(id));
    }

    private long configuredCatalogId() {
        try {
            long id = Long.parseLong(catalogId.trim());
            if (id <= 0 || id > 9007199254740991L) throw new NumberFormatException();
            return id;
        } catch (NumberFormatException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
