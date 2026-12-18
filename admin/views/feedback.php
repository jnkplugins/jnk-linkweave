<?php
/**
 * Feedback screen (free core). Sends a message to the people who make
 * Linkweave through the site's own wp_mail(). Handler: JnkLinkweave\Admin\Feedback.
 */
defined( "ABSPATH" ) || exit;
// phpcs:disable WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedVariableFound -- template-scope variables, not globals.
use JnkLinkweave\Admin\Feedback;
use JnkLinkweave\Admin\UI;

$status = isset( $_GET["lw_feedback"] ) ? sanitize_key( wp_unslash( $_GET["lw_feedback"] ) ) : ""; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only status flag after a redirect.
$user   = wp_get_current_user();

UI::open(
    __( "Feedback", "jnk-linkweave" ),
    __( "Found a bug, have an idea, or a question? Your message goes straight to the people who make Linkweave.", "jnk-linkweave" ),
    '<a class="button" href="' . esc_url( "https://jnkplugins.com/jnk-linkweave/faq.php" ) . '" target="_blank" rel="noopener noreferrer">' . esc_html__( "Read the FAQ", "jnk-linkweave" ) . "</a>"
);
?>
<?php if ( "sent" === $status ) : ?>
    <div class="notice notice-success inline"><p><?php esc_html_e( "Thanks! Your message was sent. If you left an email address, we will reply there.", "jnk-linkweave" ); ?></p></div>
<?php elseif ( "ratelimited" === $status ) : ?>
    <div class="notice notice-warning inline"><p><?php esc_html_e( "You have sent several messages in the last hour. Please try again a little later.", "jnk-linkweave" ); ?></p></div>
<?php elseif ( "empty" === $status ) : ?>
    <div class="notice notice-error inline"><p><?php esc_html_e( "Please write a message before sending.", "jnk-linkweave" ); ?></p></div>
<?php elseif ( "error" === $status ) : ?>
    <div class="notice notice-error inline"><p><?php esc_html_e( "Sorry, your message could not be sent. Your site's email may not be set up. You can also write to support@jnkplugins.com.", "jnk-linkweave" ); ?></p></div>
<?php endif; ?>

<form method="post" action="<?php echo esc_url( admin_url( "admin-post.php" ) ); ?>" style="max-width:820px">
    <?php wp_nonce_field( Feedback::NONCE ); ?>
    <input type="hidden" name="action" value="<?php echo esc_attr( Feedback::ACTION ); ?>">

    <?php /* Honeypot: hidden from people, tempting to bots. */ ?>
    <div aria-hidden="true" style="position:absolute;inset-inline-start:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden">
        <label for="lw_website"><?php esc_html_e( "Leave this field empty", "jnk-linkweave" ); ?></label>
        <input type="text" id="lw_website" name="lw_website" value="" tabindex="-1" autocomplete="off">
    </div>

    <table class="form-table" role="presentation">
        <tr>
            <th scope="row"><label for="lw_type"><?php esc_html_e( "What is it about?", "jnk-linkweave" ); ?></label></th>
            <td>
                <select id="lw_type" name="lw_type">
                    <?php foreach ( Feedback::types() as $key => $label ) : ?>
                        <option value="<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></option>
                    <?php endforeach; ?>
                </select>
            </td>
        </tr>
        <tr>
            <th scope="row"><label for="lw_message"><?php esc_html_e( "Message", "jnk-linkweave" ); ?></label></th>
            <td>
                <textarea id="lw_message" name="lw_message" rows="8" class="large-text" required></textarea>
            </td>
        </tr>
        <tr>
            <th scope="row"><label for="lw_reply_email"><?php esc_html_e( "Your email", "jnk-linkweave" ); ?></label></th>
            <td>
                <input type="email" id="lw_reply_email" name="lw_reply_email" class="regular-text" value="<?php echo esc_attr( $user->user_email ); ?>" autocomplete="email">
                <p class="description"><?php esc_html_e( "So we can reply. Clear it to send without one.", "jnk-linkweave" ); ?></p>
            </td>
        </tr>
        <tr>
            <th scope="row"><?php esc_html_e( "Site info", "jnk-linkweave" ); ?></th>
            <td>
                <label for="lw_site_info">
                    <input type="checkbox" id="lw_site_info" name="lw_site_info" value="1" checked>
                    <?php esc_html_e( "Include basic site info to help us find the problem", "jnk-linkweave" ); ?>
                </label>
                <p class="description"><?php esc_html_e( "Sends: WordPress, PHP and Linkweave versions, the active theme, your site URL and any missing database tables. No personal data.", "jnk-linkweave" ); ?></p>
            </td>
        </tr>
    </table>

    <?php submit_button( __( "Send message", "jnk-linkweave" ), "primary", "submit", false ); ?>
    <p class="description"><?php esc_html_e( "Sent with your site's own email. Nothing else leaves your site.", "jnk-linkweave" ); ?></p>
</form>
<?php UI::close(); ?>
