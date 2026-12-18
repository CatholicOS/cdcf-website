<?php

/**
 * Reading the Foundation's Substack: the list of its posts, and the text of
 * one, without Substack's own forms and markup.
 */

defined('ABSPATH') || exit;

const CDCF_SUBSTACK_URL = 'https://catholicdigitalcommons.substack.com';

/** Posts per archive request: Substack rejects more than 25. */
const CDCF_SUBSTACK_PAGE_SIZE = 25;

/** Archive requests at most: 500 posts. */
const CDCF_SUBSTACK_MAX_PAGES = 20;

/**
 * The JSON at an address under CDCF_SUBSTACK_URL.
 *
 * @return array<mixed>|WP_Error
 */
function cdcf_substack_get(string $url) {
    $response = wp_remote_get($url, [
        'timeout'    => 15,
        'user-agent' => 'CatholicDigitalCommons-website (+https://catholicdigitalcommons.org)',
    ]);
    if (is_wp_error($response)) {
        return $response;
    }
    $code = (int) wp_remote_retrieve_response_code($response);
    $json = json_decode((string) wp_remote_retrieve_body($response), true);
    if ($code !== 200 || !is_array($json)) {
        return new WP_Error('substack_unreadable', "Substack answered {$code} without usable data.", ['status' => 502]);
    }
    return $json;
}

/**
 * One archive entry in the form the import uses, or null when it is not a
 * public post of ours.
 *
 * @param mixed $entry
 * @return array<string,mixed>|null
 */
function cdcf_substack_entry($entry): ?array {
    if (!is_array($entry) || ($entry['audience'] ?? '') !== 'everyone') {
        return null;
    }
    $slug = (string) ($entry['slug'] ?? '');
    $url  = CDCF_SUBSTACK_URL . '/p/' . $slug;
    if (preg_match('/^[\w-]+$/', $slug) !== 1 || ($entry['canonical_url'] ?? '') !== $url) {
        return null;
    }

    $handles = [];
    foreach ((array) ($entry['publishedBylines'] ?? []) as $byline) {
        $handle = cdcf_normalize_substack_handle((string) ($byline['handle'] ?? ''));
        if ($handle !== '') {
            $handles[] = $handle;
        }
    }
    $tags = [];
    foreach ((array) ($entry['postTags'] ?? []) as $tag) {
        if (!empty($tag['name']) && !empty($tag['slug']) && empty($tag['hidden'])) {
            $tags[] = ['name' => (string) $tag['name'], 'slug' => (string) $tag['slug']];
        }
    }

    return [
        'url'      => $url,
        // Substack's number for the post, which stays when its address changes; 0 when unknown.
        'id'       => filter_var($entry['id'] ?? 0, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) ?: 0,
        'slug'     => $slug,
        'title'    => trim((string) ($entry['title'] ?? '')),
        'subtitle' => trim((string) ($entry['subtitle'] ?? '')),
        'date'     => (string) ($entry['post_date'] ?? ''),
        'language' => (string) ($entry['language'] ?? ''),
        'cover'    => (string) ($entry['cover_image'] ?? ''),
        'handles'  => $handles,
        'tags'     => $tags,
    ];
}

/**
 * Every public post, newest first. A request that fails gives an error rather
 * than the posts read so far.
 *
 * @return list<array<string,mixed>>|WP_Error
 */
function cdcf_substack_archive() {
    // By address: a post published between two requests shifts the pages, so
    // that one comes back twice.
    $posts  = [];
    $cursor = '';
    for ($page = 0; $page < CDCF_SUBSTACK_MAX_PAGES; $page++) {
        $args = ['sort' => 'new', 'limit' => CDCF_SUBSTACK_PAGE_SIZE];
        if ($cursor !== '') {
            $args['cursor'] = rawurlencode($cursor);
        }
        $json = cdcf_substack_get(add_query_arg($args, CDCF_SUBSTACK_URL . '/api/v1/archive'));
        if (is_wp_error($json)) {
            return $json;
        }
        $entries = array_is_list($json) ? $json : ($json['posts'] ?? null);
        if (!is_array($entries)) {
            return new WP_Error('substack_unreadable', 'Substack sent no list of posts.', ['status' => 502]);
        }
        foreach (array_filter(array_map('cdcf_substack_entry', $entries)) as $post) {
            $posts[$post['url']] = $post;
        }
        $cursor = (string) ($json['nextCursor'] ?? '');
        if ($cursor === '') {
            break;
        }
    }
    return array_values($posts);
}

/**
 * The text of a post as clean HTML.
 *
 * @return string|WP_Error
 */
function cdcf_substack_body(string $slug) {
    if (preg_match('/^[\w-]+$/', $slug) !== 1) {
        return new WP_Error('invalid_slug', 'Not the name of a Substack post.');
    }
    $json = cdcf_substack_get(CDCF_SUBSTACK_URL . '/api/v1/posts/' . $slug);
    if (is_wp_error($json)) {
        return $json;
    }
    $html = is_string($json['body_html'] ?? null) ? cdcf_clean_substack_html($json['body_html']) : '';
    return $html !== ''
        ? $html
        : new WP_Error('substack_empty', "The Substack post {$slug} has no text.", ['status' => 502]);
}

/** Replace an element with what it contains. */
function cdcf_unwrap_element(DOMElement $element): void {
    while ($element->firstChild) {
        $element->parentNode->insertBefore($element->firstChild, $element);
    }
    $element->parentNode->removeChild($element);
}

/**
 * Replace an embedded tweet with a quotation of it and a link, and an
 * embedded Substack post with a link under its title. Without readable
 * details, the embed becomes its first link, or goes.
 */
function cdcf_replace_substack_embed(DOMDocument $document, DOMElement $embed): void {
    $attrs = json_decode($embed->getAttribute('data-attrs'), true);
    $attrs = is_array($attrs) ? $attrs : [];
    $url   = is_string($attrs['url'] ?? null) && str_starts_with($attrs['url'], 'https://') ? $attrs['url'] : '';
    $text  = static fn(string $key): string => is_string($attrs[$key] ?? null) ? trim($attrs[$key]) : '';
    $link  = static function (string $href, string $label) use ($document): DOMElement {
        $a = $document->createElement('a');
        $a->setAttribute('href', $href);
        $a->appendChild($document->createTextNode($label));
        return $a;
    };

    if ($url === '') {
        $replacement = null;
        foreach ($embed->getElementsByTagName('a') as $a) {
            $href = $a->getAttribute('href');
            if (str_starts_with($href, 'https://')) {
                $replacement = $document->createElement('p');
                $replacement->appendChild($link($href, $href));
                break;
            }
        }
    } elseif (str_contains(' ' . $embed->getAttribute('class') . ' ', ' tweet ')) {
        $words  = $text('full_text') !== '' ? $text('full_text') : trim((string) preg_replace('/\s+/u', ' ', $embed->textContent));
        $handle = $text('username');
        $author = trim($text('name') . ($handle !== '' ? " (@{$handle})" : ''));
        $replacement = $document->createElement('blockquote');
        if ($words !== '') {
            $quote = $document->createElement('p');
            $quote->appendChild($document->createTextNode($words));
            $replacement->appendChild($quote);
        }
        $credit = $document->createElement('p');
        if ($author !== '') {
            $credit->appendChild($document->createTextNode("— {$author} · "));
        }
        $credit->appendChild($link($url, 'View on X'));
        $replacement->appendChild($credit);
    } else {
        $replacement = $document->createElement('p');
        $replacement->appendChild($link($url, $text('title') !== '' ? $text('title') : $url));
    }

    if ($replacement) {
        $embed->parentNode->insertBefore($replacement, $embed);
    }
    $embed->parentNode->removeChild($embed);
}

/**
 * A post's text without Substack's forms, buttons, wrappers and attributes.
 * An embed (a video, for example) becomes a link to its address; a tweet a
 * quotation with a link, and another Substack post a link under its title.
 */
function cdcf_clean_substack_html(string $html): string {
    $document = new DOMDocument();
    $previous = libxml_use_internal_errors(true); // It does not know HTML5 elements.
    $document->loadHTML('<?xml encoding="UTF-8"?><html><body>' . $html . '</body></html>');
    libxml_clear_errors();
    libxml_use_internal_errors($previous);
    $xpath = new DOMXPath($document);

    $own    = CDCF_SUBSTACK_URL;
    $share  = "//a[contains(@class, 'button')][starts-with(@href, '{$own}/')][contains(@href, 'action=share') or contains(@href, '/comments')]";
    $remove = [
        "//div[contains(@class, 'captioned-button-wrap')][.{$share}]", // With its caption.
        // The label tells the editor of a poem that its spacing is kept.
        '//form', '//label', '//input', '//button', '//svg', '//script', '//style', '//comment()',
        '//*[contains(@class, "subscription-widget")]',
        "//a[contains(@class, 'button')][starts-with(@href, '{$own}/subscribe')]",
        $share,
    ];
    foreach ($remove as $query) {
        foreach (iterator_to_array($xpath->query($query)) as $node) {
            $node->parentNode?->removeChild($node);
        }
    }

    $embeds = "//div[@data-attrs][contains(concat(' ', @class, ' '), ' tweet ') or contains(@class, 'embedded-post')]";
    foreach (iterator_to_array($xpath->query($embeds)) as $embed) {
        if ($embed->parentNode) { // Not inside an embed already replaced.
            cdcf_replace_substack_embed($document, $embed);
        }
    }

    foreach (iterator_to_array($xpath->query('//iframe')) as $embed) {
        $address = $embed->getAttribute('src');
        if (str_starts_with($address, 'https://')) {
            $link = $document->createElement('a');
            $link->setAttribute('href', $address);
            $link->appendChild($document->createTextNode($address));
            $paragraph = $document->createElement('p');
            $paragraph->appendChild($link);
            $embed->parentNode->insertBefore($paragraph, $embed);
        }
        $embed->parentNode->removeChild($embed);
    }

    // `source` is unwrapped, not removed: the parser takes it for an element
    // that contains what follows, the image included.
    $unwrap = '//div | //picture | //source | //a[contains(@class, "image-link")]';
    foreach (iterator_to_array($xpath->query($unwrap)) as $element) {
        cdcf_unwrap_element($element);
    }

    $keep = ['a' => ['href'], 'img' => ['src', 'alt', 'width', 'height'], 'ol' => ['start']];
    foreach (iterator_to_array($xpath->query('//body//@*')) as $attribute) {
        $element = $attribute->ownerElement;
        $allowed = [...($keep[$element->nodeName] ?? []), 'id'];
        if (!in_array($attribute->nodeName, $allowed, true)) {
            $element->removeAttribute($attribute->nodeName);
        }
    }
    foreach (iterator_to_array($xpath->query('//p[not(normalize-space()) and not(.//img)]')) as $empty) {
        $empty->parentNode->removeChild($empty);
    }

    $clean = '';
    foreach ($document->getElementsByTagName('body')->item(0)->childNodes ?? [] as $node) {
        $clean .= $document->saveHTML($node);
    }
    return trim(wp_kses_post(cdcf_protect_fragment_anchors($clean)));
}

/**
 * What tells one version of a post from another. Image addresses count by the
 * file they name: Substack also puts the size in them.
 */
function cdcf_substack_fingerprint(string $title, string $subtitle, string $html): string {
    $html = (string) preg_replace_callback(
        '#https://substackcdn\.com/image/fetch/[^"]*/(https%3A[^"/?]+)#',
        static fn(array $match): string => rawurldecode($match[1]),
        $html
    );
    return hash('sha256', (string) wp_json_encode([$title, $subtitle, $html]));
}
