package com.llmcache.gateway.llm;

import com.llmcache.gateway.exception.BadRequestException;

import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.util.regex.Pattern;

/**
 * Настройки нейросети, которые пользователь вводит на сайте: ключ, модель и адрес API.
 * Они приходят в заголовках каждого запроса и нигде не сохраняются на сервере.
 * Пустые значения (null) значат «использовать то, что настроено на AI-сервисе по умолчанию».
 */
public record LlmSettings(String apiKey, String model, String baseUrl) {

    private static final Pattern MODEL = Pattern.compile("[A-Za-z0-9._:/\\-]{1,100}");
    private static final Pattern IPV4 = Pattern.compile("\\d{1,3}(\\.\\d{1,3}){3}");

    public static LlmSettings of(String apiKey, String model, String baseUrl) {
        String key = blankToNull(apiKey);
        String mdl = blankToNull(model);
        String url = blankToNull(baseUrl);

        if (key != null && key.length() > 500) {
            throw new BadRequestException("API key is too long");
        }
        if (mdl != null && !MODEL.matcher(mdl).matches()) {
            throw new BadRequestException("Model name contains invalid characters");
        }
        if (url != null) {
            checkBaseUrl(url);
        }
        return new LlmSettings(key, mdl, url);
    }

    public static LlmSettings keyOnly(String apiKey) {
        return new LlmSettings(blankToNull(apiKey), null, null);
    }

    /**
     * Защита от SSRF: пользователь не должен заставить наш сервер ходить на внутренние адреса.
     * Разрешаем только https и не принимаем localhost и частные IP-адреса.
     * Важно: имя хоста, которое DNS превращает во внутренний IP, эта проверка не ловит —
     * для боевого режима такую же проверку нужно повторить в AI-сервисе после разрешения DNS.
     */
    private static void checkBaseUrl(String url) {
        if (url.length() > 200) {
            throw new BadRequestException("API base URL is too long");
        }
        URI uri;
        try {
            uri = new URI(url);
        } catch (URISyntaxException e) {
            throw new BadRequestException("API base URL is not a valid URL");
        }
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null) {
            throw new BadRequestException("API base URL must start with https://");
        }
        String h = host.toLowerCase();
        if (h.equals("localhost") || h.endsWith(".local") || h.endsWith(".internal")) {
            throw new BadRequestException("API base URL must be a public address");
        }
        boolean ipLiteral = IPV4.matcher(h).matches() || h.contains(":");
        if (ipLiteral) {
            try {
                InetAddress a = InetAddress.getByName(h.replace("[", "").replace("]", ""));
                if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress()
                        || a.isSiteLocalAddress() || a.isMulticastAddress()) {
                    throw new BadRequestException("API base URL must be a public address");
                }
            } catch (UnknownHostException e) {
                throw new BadRequestException("API base URL is not a valid address");
            }
        }
    }

    private static String blankToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }
}
