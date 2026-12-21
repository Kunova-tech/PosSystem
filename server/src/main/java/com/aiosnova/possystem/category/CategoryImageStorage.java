package com.aiosnova.possystem.category;

import jakarta.annotation.PreDestroy;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkClientException;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.S3Exception;

@Service
@Profile("database")
class CategoryImageStorage implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(CategoryImageStorage.class);
    static final int MAX_BYTES = 50_000_000;
    private static final String PREFIX = "possystem/categories/";
    private final String bucket;
    private final boolean customEndpoint;
    private final S3Client s3;

    CategoryImageStorage(Environment environment) {
        String config = setting(environment, "POSSYSTEM_S3_BUCKET").isEmpty()
                && !setting(environment, "AVATAR_S3_ENDPOINT").isEmpty()
                ? "AVATAR_S3_" : "POSSYSTEM_S3_";
        bucket = setting(environment, config + "BUCKET");
        String endpoint = setting(environment, config + "ENDPOINT");
        customEndpoint = !endpoint.isEmpty();
        if (this.bucket.isEmpty()) {
            s3 = null;
            return;
        }
        String region = setting(environment, config + "REGION");
        if (region.isEmpty()) {
            throw new IllegalStateException(config + "REGION is required when " + config + "BUCKET is set");
        }
        var builder = S3Client.builder()
                .region(Region.of(region))
                .overrideConfiguration(options -> options.apiCallTimeout(Duration.ofSeconds(8)));
        if (customEndpoint) {
            String accessKey = setting(environment, config + "ACCESS_KEY");
            String secretKey = setting(environment, config + "SECRET_KEY");
            if (accessKey.isEmpty() || secretKey.isEmpty()) {
                throw new IllegalStateException(config + "ACCESS_KEY and " + config + "SECRET_KEY are required for a custom endpoint");
            }
            builder.endpointOverride(URI.create(endpoint))
                    .forcePathStyle(true)
                    .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey)));
        }
        s3 = builder.build();
    }

    private static String setting(Environment environment, String name) {
        return environment.getProperty(name, "").trim();
    }

    @Override
    public void run(org.springframework.boot.ApplicationArguments args) {
        if (s3 == null) return;
        try {
            s3.putObject(request -> request.bucket(bucket).key(PREFIX).ifNoneMatch("*"), RequestBody.empty());
        } catch (S3Exception exception) {
            if (exception.statusCode() == 412) return;
            if (customEndpoint && exception.statusCode() == 404) {
                log.warn("Skipping category image folder initialization because the local S3 bucket was not found.");
                return;
            }
            throw exception;
        } catch (SdkClientException exception) {
            if (!customEndpoint) throw exception;
            log.warn("Skipping category image folder initialization because the local S3 endpoint is unavailable.");
        }
    }

    @PreDestroy
    void close() {
        if (s3 != null) s3.close();
    }

    void save(String key, byte[] bytes) {
        if (s3 == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Catalog image storage is disabled.");
        }
        String contentType = validatedContentType(bytes);
        try {
            s3.putObject(request -> request.bucket(bucket).key(key).contentType(contentType),
                    RequestBody.fromBytes(bytes));
        } catch (SdkException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Could not save the catalog image.", exception);
        }
    }

    void delete(String key) {
        if (s3 == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Catalog image storage is disabled.");
        }
        try {
            s3.deleteObject(request -> request.bucket(bucket).key(key));
        } catch (SdkException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Could not remove the catalog image.", exception);
        }
    }

    SavedImage read(String key) {
        return read(key, null);
    }

    // S3 handles the validator without downloading an unchanged image.
    SavedImage read(String key, String ifNoneMatch) {
        if (s3 == null) throw imageNotFound();
        try (var image = s3.getObject(request -> request.bucket(bucket).key(key).ifNoneMatch(ifNoneMatch))) {
            byte[] bytes = image.readNBytes(MAX_BYTES + 1);
            String contentType = image.response().contentType();
            if (bytes.length > MAX_BYTES || !("image/jpeg".equals(contentType) || "image/png".equals(contentType))) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Stored catalog image is invalid.");
            }
            return new SavedImage(bytes, contentType, image.response().eTag());
        } catch (S3Exception exception) {
            if (exception.statusCode() == 304) return null;
            if (exception.statusCode() == 404) throw imageNotFound();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Could not read the catalog image.", exception);
        } catch (SdkException | IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Could not read the catalog image.", exception);
        }
    }


    private static ResponseStatusException imageNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Catalog image not found.");
    }

    static String validatedContentType(byte[] bytes) {
        if (bytes.length > MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Catalog images must be 50 MB or smaller.");
        }
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (readers.hasNext()) {
                var reader = readers.next();
                try {
                    reader.setInput(input, true, true);
                    String mediaType = switch (reader.getFormatName()) {
                        case "JPEG" -> "image/jpeg";
                        case "png" -> "image/png";
                        default -> null;
                    };
                    if (mediaType != null) {
                        var parameters = reader.getDefaultReadParam();
                        int sample = Math.max(1, (int) Math.ceil(Math.max(reader.getWidth(0), reader.getHeight(0)) / 2048.0));
                        parameters.setSourceSubsampling(sample, sample, 0, 0);
                        reader.read(0, parameters);
                        return mediaType;
                    }
                } finally {
                    reader.dispose();
                }
            }
        } catch (IOException | IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Invalid catalog image.", exception);
        }
        throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Use a PNG or JPEG image up to 50 MB.");
    }

    record SavedImage(byte[] bytes, String contentType, String etag) {
        SavedImage(byte[] bytes, String contentType) {
            this(bytes, contentType, null);
        }
    }
}
