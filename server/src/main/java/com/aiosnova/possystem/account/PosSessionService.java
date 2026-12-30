package com.aiosnova.possystem.account;

import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.sql.Timestamp;
import java.util.Base64;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.*;
import org.springframework.web.server.ResponseStatusException;
import com.aiosnova.possystem.catalog.PosCatalogService;

@Service
@Profile("database")
public class PosSessionService {
    public record Actor(Long accountId, Long catalogId, String name) {}
    private final JdbcTemplate jdbc;
    private final PosCatalogService catalogs;
    private final SecureRandom random = new SecureRandom();
    public PosSessionService(JdbcTemplate jdbc, PosCatalogService catalogs) { this.jdbc = jdbc; this.catalogs = catalogs; }
    static String hash(String value) {
        try { return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
    private String token() { byte[] bytes = new byte[32]; random.nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    public static String cookie(HttpServletRequest request, String name) {
        if (request.getCookies() != null) for (var cookie : request.getCookies()) if (name.equals(cookie.getName())) return cookie.getValue();
        return null;
    }
    public HttpHeaders issue(Long accountId, Long catalogId, HttpServletRequest request) {
        requireAccount(accountId, catalogId);
        String session = token(), csrf = token();
        String previous = cookie(request, "pos_session");
        if (previous != null) jdbc.update("DELETE FROM pos_sessions WHERE token_hash = ?", hash(previous));
        jdbc.update("DELETE FROM pos_sessions WHERE expires_at <= ?", Timestamp.from(Instant.now()));
        jdbc.update("INSERT INTO pos_sessions (token_hash, csrf_hash, account_id, catalog_id, expires_at) VALUES (?, ?, ?, ?, ?)", hash(session), hash(csrf), accountId, catalogId, Timestamp.from(Instant.now().plusSeconds(28800)));
        var headers = new HttpHeaders();
        headers.add(HttpHeaders.SET_COOKIE, responseCookie("pos_session", session, true, "/api", request, 28800));
        headers.add(HttpHeaders.SET_COOKIE, responseCookie("pos_csrf", csrf, false, "/", request, 28800));
        return headers;
    }
    private String responseCookie(String name, String value, boolean httpOnly, String path, HttpServletRequest request, long age) {
        return ResponseCookie.from(name, value).httpOnly(httpOnly).secure(request.isSecure()).sameSite("Lax").path(path).maxAge(age).build().toString();
    }
    public Actor requireAccount(Long accountId, Long catalogId) {
        var actors = jdbc.query("SELECT a.id, a.display_name FROM pos_accounts a JOIN pos_account_catalogs m ON m.account_id = a.id WHERE a.id = ? AND a.status = 'ACTIVE' AND m.catalog_id = ? AND m.status = 'ACTIVE'", (rs, row) -> new Actor(rs.getLong("id"), catalogId, rs.getString("display_name")), accountId, catalogId);
        if (actors.isEmpty()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        try { catalogs.findById(catalogId); } catch (ResponseStatusException failure) { throw new ResponseStatusException(HttpStatus.UNAUTHORIZED); }
        return actors.getFirst();
    }
    public Actor authenticateToken(String token) {
        if (token == null || token.length() > 100) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var rows = jdbc.query("SELECT account_id, catalog_id FROM pos_sessions WHERE token_hash = ? AND expires_at > ?", (rs, row) -> new Actor(rs.getLong("account_id"), rs.getLong("catalog_id"), ""), hash(token), Timestamp.from(Instant.now()));
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var saved = rows.getFirst();
        return requireAccount(saved.accountId(), saved.catalogId());
    }
    public Actor authenticate(HttpServletRequest request, boolean write) {
        String token = cookie(request, "pos_session");
        if (token == null || token.length() > 100) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        record Saved(Long accountId, Long catalogId, String csrfHash) {}
        var rows = jdbc.query("SELECT account_id, catalog_id, csrf_hash FROM pos_sessions WHERE token_hash = ? AND expires_at > ?", (rs, row) -> new Saved(rs.getLong("account_id"), rs.getLong("catalog_id"), rs.getString("csrf_hash")), hash(token), Timestamp.from(Instant.now()));
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var saved = rows.getFirst();
        if (write) {
            String csrf = request.getHeader("X-POS-CSRF");
            if (csrf == null || !MessageDigest.isEqual(hash(csrf).getBytes(StandardCharsets.US_ASCII), saved.csrfHash().getBytes(StandardCharsets.US_ASCII))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        return requireAccount(saved.accountId(), saved.catalogId());
    }
    public HttpHeaders logout(HttpServletRequest request) {
        String token = cookie(request, "pos_session");
        if (token != null) {
            // An expired or revoked session can still clear its cookies; valid sessions require CSRF.
            var hashes = jdbc.queryForList("SELECT csrf_hash FROM pos_sessions WHERE token_hash = ?", String.class, hash(token));
            if (!hashes.isEmpty()) {
                String csrf = request.getHeader("X-POS-CSRF");
                if (csrf == null || !hash(csrf).equals(hashes.getFirst())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
            jdbc.update("DELETE FROM pos_sessions WHERE token_hash = ?", hash(token));
        }
        var headers = new HttpHeaders();
        headers.add(HttpHeaders.SET_COOKIE, responseCookie("pos_session", "", true, "/api", request, 0));
        headers.add(HttpHeaders.SET_COOKIE, responseCookie("pos_csrf", "", false, "/", request, 0));
        return headers;
    }
}
