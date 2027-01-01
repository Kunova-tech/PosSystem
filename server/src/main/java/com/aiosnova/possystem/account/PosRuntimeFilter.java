package com.aiosnova.possystem.account;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;
import com.aiosnova.possystem.catalog.PosCatalogService;

/** Standalone POS API boundary. The private management APIs retain their existing boundary. */
@Component
@Profile("database")
@Order(10)
public class PosRuntimeFilter extends OncePerRequestFilter {
    private final PosSessionService sessions;
    private final PosCatalogService catalogs;
    public PosRuntimeFilter(PosSessionService sessions, PosCatalogService catalogs) { this.sessions = sessions; this.catalogs = catalogs; }
    @Override protected boolean shouldNotFilter(HttpServletRequest request) { return !request.getRequestURI().startsWith("/api/pos-runtime/"); }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        try {
            String path = "/api/" + request.getRequestURI().substring("/api/pos-runtime/".length());
            if (path.contains("%") || path.contains("..") || path.contains(";") || path.contains("\\")) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            boolean read = "GET".equals(request.getMethod()) || "HEAD".equals(request.getMethod());
            var actor = sessions.authenticate(request, !read);
            Long catalogId;
            var parts = path.split("/");
            if (parts.length < 4) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if ("pos-catalogs".equals(parts[2])) {
                catalogId = Long.valueOf(parts[3]);
                if (!read && !(parts.length == 5 && "table-background".equals(parts[4]))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            } else if ("companies".equals(parts[2]) || "groups".equals(parts[2])) {
                Long ownerId = Long.valueOf(parts[3]);
                catalogId = ("companies".equals(parts[2]) ? catalogs.findForCompany(ownerId) : catalogs.findForGroup(ownerId)).id();
                if (parts.length < 5) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                String resource = parts[4];
                if (resource.equals("items") && parts.length >= 7 && parts[6].equals("companies")) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
                String expected = request.getHeader("X-POS-Expected-Cashier");
                if ("payments".equals(resource) && expected != null && !expected.equals("pos:" + actor.accountId())) {
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
                }
                boolean floorWrite = "PUT".equals(request.getMethod()) && resource.equals("tables") && parts.length == 6 && "layout".equals(parts[5]);
                if (!(resource.equals("orders") || (read && java.util.Set.of("tables", "items", "categories", "item-classes", "pos-catalog", "void-reasons").contains(resource))
                        || floorWrite || isCheckoutRequest(request, parts))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            } else throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if (!actor.catalogId().equals(catalogId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            request.setAttribute("posActor", actor);
            chain.doFilter(new HttpServletRequestWrapper(request) {
                @Override public String getRequestURI() { return path; }
                @Override public String getServletPath() { return path; }
                @Override public StringBuffer getRequestURL() { return new StringBuffer(super.getRequestURL().toString().replace(super.getRequestURI(), path)); }
            }, response);
        } catch (ResponseStatusException failure) {
            // failure.printStackTrace();
            response.setStatus(failure.getStatusCode().value());
        } catch (NumberFormatException failure) { response.setStatus(HttpStatus.FORBIDDEN.value()); }
    }

    private static boolean isCheckoutRequest(HttpServletRequest request, String[] parts) {
        if ("payment-methods".equals(parts[4])) {
            var values = request.getParameterValues("activeOnly");
            return "GET".equals(request.getMethod()) && parts.length == 5
                    && values != null && values.length == 1 && "true".equals(values[0]);
        }
        if (!"payments".equals(parts[4])) return false;
        return switch (request.getMethod()) {
            case "POST" -> parts.length == 5 || (parts.length == 7 && "checkout".equals(parts[5]));
            case "GET" -> parts.length == 7 && "by-request".equals(parts[5]);
            default -> false;
        };
    }
}
