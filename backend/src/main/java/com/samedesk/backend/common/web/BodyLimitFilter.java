package com.samedesk.backend.common.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;

/**
 * Refuses request bodies over {@code app.http.max-body-bytes} with 413 PAYLOAD_TOO_LARGE. The whole JSON body is held
 * in memory while it is parsed, so without a limit a few huge requests to a public endpoint (login) could use up a
 * small server's memory. A declared length is refused at once; a body sent in chunks is counted while it is read.
 */
public class BodyLimitFilter extends OncePerRequestFilter {

    private final long maxBytes;
    private final Set<String> ownLimit;

    /** ownLimit: paths that check their body size themselves (the GitHub webhook). */
    public BodyLimitFilter(long maxBytes, Set<String> ownLimit) {
        this.maxBytes = maxBytes;
        this.ownLimit = ownLimit;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return maxBytes <= 0 || ownLimit.contains(RequestPaths.of(request));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (request.getContentLengthLong() > maxBytes) {
            response.setStatus(413);
            response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.getWriter().write("{\"type\":\"about:blank\",\"title\":\"Payload too large\",\"status\":413,"
                    + "\"detail\":\"The request body may be at most " + maxBytes + " bytes.\","
                    + "\"code\":\"PAYLOAD_TOO_LARGE\"}");
            return;
        }
        // A declared length is enforced by the server; only a body without one needs counting.
        chain.doFilter(request.getContentLengthLong() >= 0 ? request : new CountedRequest(request, maxBytes), response);
    }

    private static final class CountedRequest extends HttpServletRequestWrapper {

        private final long maxBytes;
        private ServletInputStream counted;

        CountedRequest(HttpServletRequest request, long maxBytes) {
            super(request);
            this.maxBytes = maxBytes;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (counted == null) {
                counted = new CountedStream(super.getInputStream(), maxBytes);
            }
            return counted;
        }

        @Override
        public BufferedReader getReader() throws IOException {
            String charset = getCharacterEncoding();
            return new BufferedReader(new InputStreamReader(getInputStream(),
                    charset != null ? charset : StandardCharsets.UTF_8.name()));
        }
    }

    private static final class CountedStream extends ServletInputStream {

        private final ServletInputStream in;
        private long left;

        CountedStream(ServletInputStream in, long maxBytes) {
            this.in = in;
            this.left = maxBytes;
        }

        @Override
        public int read() throws IOException {
            int b = in.read();
            if (b >= 0) {
                count(1);
            }
            return b;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int n = in.read(buffer, offset, length);
            if (n > 0) {
                count(n);
            }
            return n;
        }

        /** Not an IOException: that would be reported as malformed JSON (400). GlobalExceptionHandler adds the code. */
        private void count(int n) {
            left -= n;
            if (left < 0) {
                throw new ResponseStatusException(HttpStatusCode.valueOf(413), "The request body is too large.");
            }
        }

        @Override
        public boolean isFinished() {
            return in.isFinished();
        }

        @Override
        public boolean isReady() {
            return in.isReady();
        }

        @Override
        public void setReadListener(ReadListener listener) {
            in.setReadListener(listener);
        }
    }
}
