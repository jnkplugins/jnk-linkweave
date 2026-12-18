<?php
namespace JnkLinkweave\Admin;

use JnkLinkweave\Rules_Engine;

defined( "ABSPATH" ) || exit;

/**
 * The "Feedback" screen (free core, in every build): a site admin sends the
 * people who make Linkweave a bug report, an idea or a question.
 *
 * Mail goes out through the site's own wp_mail(). No external HTTP, nothing
 * from the licensing client, so it stays wordpress.org-clean. A honeypot and a
 * per-user hourly limit keep the form from being used as a relay. Same shape as
 * Trinity Forms and EntryVault's Feedback & Support pages.
 */
class Feedback {

    public const SLUG       = Admin::MENU_SLUG . "-feedback";
    public const CAPABILITY = "manage_options";
    public const ACTION     = "jnk_linkweave_send_feedback";
    public const NONCE      = "jnk_linkweave_feedback";

    /** Messages one user may send per hour. */
    public const RATE_LIMIT = 5;

    public static function register(): void {
        add_action( "admin_post_" . self::ACTION, [ __CLASS__, "handle" ] );
    }

    public static function url( string $status = "" ): string {
        $url = admin_url( "admin.php?page=" . self::SLUG );
        return "" === $status ? $url : add_query_arg( "lw_feedback", $status, $url );
    }

    /**
     * Feedback types: key => label shown in the form.
     *
     * @return array<string,string>
     */
    public static function types(): array {
        return [
            "bug"      => __( "Bug report", "jnk-linkweave" ),
            "feature"  => __( "Feature request", "jnk-linkweave" ),
            "question" => __( "Question", "jnk-linkweave" ),
            "praise"   => __( "Praise", "jnk-linkweave" ),
            "other"    => __( "Other", "jnk-linkweave" ),
        ];
    }

    /** admin-post handler: nonce + capability, then send and go back to the form. */
    public static function handle(): void {
        check_admin_referer( self::NONCE );
        if ( ! current_user_can( self::CAPABILITY ) ) {
            wp_die( esc_html__( "You do not have permission to do this.", "jnk-linkweave" ), "", [ "response" => 403 ] );
        }
        // Fields are read and sanitized one by one in send().
        $status = self::send( wp_unslash( $_POST ) ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- sanitized per field in send().
        wp_safe_redirect( self::url( $status ) );
        exit;
    }

    /**
     * Send one message. $input is the unslashed form data.
     *
     * @param array<string,mixed> $input
     * @return string "sent", "ratelimited", "empty", "error" or "forbidden".
     */
    public static function send( array $input ): string {
        if ( ! current_user_can( self::CAPABILITY ) ) {
            return "forbidden";
        }

        // Honeypot: people never fill a hidden field. Say "sent" and drop it.
        if ( "" !== trim( sanitize_text_field( (string) ( $input["lw_website"] ?? "" ) ) ) ) {
            return "sent";
        }

        $rl_key = "jnk_linkweave_feedback_rl_" . get_current_user_id();
        $count  = (int) get_transient( $rl_key );
        if ( $count >= self::RATE_LIMIT ) {
            return "ratelimited";
        }

        $message = sanitize_textarea_field( (string) ( $input["lw_message"] ?? "" ) );
        if ( "" === trim( $message ) ) {
            return "empty";
        }

        $type = sanitize_key( (string) ( $input["lw_type"] ?? "" ) );
        if ( ! isset( self::types()[ $type ] ) ) {
            $type = "other";
        }
        // The mail is read by us, so its labels stay English whatever the site language.
        $type_label = [
            "bug"      => "Bug report",
            "feature"  => "Feature request",
            "question" => "Question",
            "praise"   => "Praise",
            "other"    => "Other",
        ][ $type ];

        $reply     = sanitize_email( (string) ( $input["lw_reply_email"] ?? "" ) );
        $has_reply = "" !== $reply && is_email( $reply );

        $host = wp_parse_url( home_url(), PHP_URL_HOST );
        $host = is_string( $host ) && "" !== $host ? $host : "site";

        $lines = [
            $message,
            "",
            "Type: " . $type_label,
            "Reply to: " . ( $has_reply ? $reply : "(not provided)" ),
        ];
        if ( ! empty( $input["lw_site_info"] ) ) {
            $lines = array_merge( $lines, [ "", "--- Site info (no personal data) ---" ], self::site_info() );
        }

        /** Filter: jnk_linkweave_feedback_recipient. Where Feedback messages go. */
        $to      = (string) apply_filters( "jnk_linkweave_feedback_recipient", "support@jnkplugins.com" );
        $subject = sprintf( "[Linkweave feedback] %s - %s", $type_label, $host );
        $headers = [ "Content-Type: text/plain; charset=UTF-8" ];
        if ( $has_reply ) {
            $headers[] = "Reply-To: " . $reply;
        }

        $sent = wp_mail( $to, $subject, implode( "\n", $lines ), $headers );

        // Every attempt counts, sent or not, so a broken mailer cannot be hammered.
        set_transient( $rl_key, $count + 1, HOUR_IN_SECONDS );

        return $sent ? "sent" : "error";
    }

    /**
     * What "Include site info" adds: versions, theme, site URL, and any missing
     * database tables (the error notices send people here).
     *
     * @return string[]
     */
    public static function site_info(): array {
        $theme   = wp_get_theme();
        $pro     = defined( "JNK_LINKWEAVE_PRO" ) && JNK_LINKWEAVE_PRO;
        $info    = [
            "WordPress: " . get_bloginfo( "version" ),
            "PHP: " . PHP_VERSION,
            "JnK Linkweave: " . JNK_LINKWEAVE_VERSION . ( $pro ? " (Pro build, " . ( Rules_Engine::is_pro() ? "licensed" : "not licensed" ) . ")" : " (free)" ),
            "Theme: " . $theme->get( "Name" ) . " " . $theme->get( "Version" ),
            "Site URL: " . home_url(),
        ];
        $missing = \JnkLinkweave_Activator::missing_tables();
        if ( $missing ) {
            $problem = \JnkLinkweave_Activator::schema_problem();
            $info[]  = "Missing tables: " . implode( ", ", $missing )
                . ( $problem && "" !== $problem["error"] ? " (" . $problem["error"] . ")" : "" );
        }
        return $info;
    }

    public static function render(): void {
        if ( ! current_user_can( self::CAPABILITY ) ) {
            wp_die( esc_html__( "You do not have permission to access this page.", "jnk-linkweave" ) );
        }
        include JNK_LINKWEAVE_PATH . "admin/views/feedback.php";
    }
}
