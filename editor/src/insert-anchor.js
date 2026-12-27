import { subscribe } from '@wordpress/data';
import { create, insert, toHTMLString } from '@wordpress/rich-text';
import {
	decodeEntities,
	escapeHtml,
	findInText,
	readableTitle,
	titlePhrases,
} from './phrases';
import { linkFirstWords } from '../elementor/link-words';

/**
 * Shared link-insertion helpers for the free and Pro editor sidebars.
 *
 * These live in one module on purpose. The Pro sidebar replaces the free
 * suggestion list wholesale rather than extending it, so the two carried
 * their own copies of this logic — and when the free copy was fixed, Pro
 * customers kept the broken one. Import from here in both.
 */

/**
 * Read a block's rich-text content as an HTML string.
 *
 * WordPress 6.6 changed `content` on core/paragraph and friends from a plain
 * string to a RichTextData object, so a `typeof === 'string'` test rejected
 * every paragraph on a current install.
 *
 * @param {Object} block Block from the block-editor store.
 * @return {string|null} HTML, or null when the block holds no rich text.
 */
export function contentHtml( block ) {
	const content = block?.attributes?.content;
	if ( content === undefined || content === null ) {
		return null;
	}
	if ( typeof content === 'string' ) {
		return content;
	}
	if ( typeof content.toHTMLString === 'function' ) {
		return content.toHTMLString();
	}
	if ( typeof content.toString === 'function' ) {
		return String( content );
	}
	return null;
}

/**
 * Anchor markup for a suggestion.
 *
 * @param {Object} suggestion Suggestion with url and title.
 * @return {string} The <a> markup.
 */
export function anchorHtml( suggestion ) {
	return `<a href="${
		suggestion.url
	}" class="jnk-linkweave-suggested">${ escapeHtml(
		readableTitle( suggestion.title )
	) }</a>`;
}

export { readableTitle, titlePhrases };

/**
 * Find an unlinked, unformatted whole-word occurrence of one of the title's
 * phrases in the rich-text value.
 *
 * @param {Object} value      Rich-text value of the block.
 * @param {Object} suggestion Suggestion whose title supplies the phrases.
 * @return {{start:number,end:number}|null} Range in value.text.
 */
function findPhraseRange( value, suggestion ) {
	return findInText( value.text || '', suggestion.title, ( start, end ) => {
		for ( let i = start; i < end; i++ ) {
			if (
				( value.formats &&
					value.formats[ i ] &&
					value.formats[ i ].length ) ||
				( value.replacements && value.replacements[ i ] )
			) {
				return false;
			}
		}
		return true;
	} );
}

/**
 * Insert one or more suggestion links into a block's content.
 *
 * Each link goes onto words the writer already used when a phrase from the
 * suggestion's title is in the text ("WordPress caching" in "…speeds up WordPress
 * caching…"). Only when no phrase is there is the title appended, and then with a
 * separator. Several appended links used to be glued together with nothing between
 * them, because insert() leaves a caret behind and the space was only added when
 * there was no caret.
 *
 * Always passes an explicit position. `insert()` otherwise defaults to
 * value.start/value.end, which are undefined for a block selected without a
 * caret in its text — and the resulting slice-and-concat duplicated the whole block.
 *
 * @param {string} html        Current block HTML.
 * @param {Array}  suggestions Suggestions to insert, in order.
 * @return {{html:string, anchors:Array<{suggestion:Object,text:string,placed:boolean}>}} The new HTML and where each link went.
 */
export function placeAnchors( html, suggestions ) {
	let value = create( { html } );
	const anchors = [];
	let appended = 0;

	suggestions.forEach( ( suggestion ) => {
		const range = findPhraseRange( value, suggestion );
		if ( range ) {
			const words = value.text.slice( range.start, range.end );
			value = insert(
				value,
				create( {
					html: `<a href="${
						suggestion.url
					}" class="jnk-linkweave-suggested">${ escapeHtml(
						words
					) }</a>`,
				} ),
				range.start,
				range.end
			);
			anchors.push( { suggestion, text: words, placed: true } );
			return;
		}

		const end = value.text.length;
		let separator = '';
		if ( appended > 0 ) {
			separator = ', ';
		} else if ( end > 0 && ! /\s$/.test( value.text ) ) {
			separator = ' ';
		}
		value = insert(
			value,
			create( { html: separator + anchorHtml( suggestion ) } ),
			end,
			end
		);
		appended++;
		anchors.push( {
			suggestion,
			text: readableTitle( suggestion.title ),
			placed: false,
		} );
	} );

	return { html: toHTMLString( { value } ), anchors };
}

/**
 * Insert one or more anchors into a block's content and return the new HTML.
 *
 * @param {string} html        Current block HTML.
 * @param {Array}  suggestions Suggestions to insert, in order.
 * @return {string} Updated HTML.
 */
export function withAnchors( html, suggestions ) {
	return placeAnchors( html, suggestions ).html;
}

/** The paragraph last clicked in each Classic block: clientId => { tag, index }. */
const lastPlace = {};

/**
 * The document the blocks are drawn in: the editor's iframe, or this page.
 *
 * @return {Document} The canvas document.
 */
function canvasDocument() {
	const frame = document.querySelector( 'iframe[name="editor-canvas"]' );
	return ( frame && frame.contentDocument ) || document;
}

/** Canvas documents already listened to. */
const watched = new WeakSet();

/**
 * Remember the paragraph or list item clicked in a Classic block.
 *
 * In the iframed editor (WordPress 7) a Classic block is a preview: there is no
 * TinyMCE and no caret, and a click leaves no selection in the text either, so
 * the click itself is the only sign of where the writer wants the link.
 * The canvas can be drawn again (device preview, template view), hence the check
 * on every store change.
 */
export function watchClicks() {
	subscribe( () => {
		const doc = canvasDocument();
		if ( watched.has( doc ) ) {
			return;
		}
		watched.add( doc );
		doc.addEventListener(
			'pointerdown',
			( e ) => {
				const root = e.target?.closest?.(
					'[data-type="core/freeform"]'
				);
				if ( ! root ) {
					return;
				}
				const spot = e.target.closest( 'p, li' );
				const inside = spot && root.contains( spot );
				const tag = inside ? spot.nodeName.toLowerCase() : '';
				lastPlace[ root.dataset.block ] = inside
					? {
							tag,
							index: [ ...root.querySelectorAll( tag ) ].indexOf(
								spot
							),
					  }
					: null;
			},
			true
		);
	} );
}

/**
 * The paragraph or list item last clicked in a Classic block.
 *
 * @param {string} clientId The Classic block's client ID.
 * @return {{tag:string,index:number,text:string}|null} Which element of its kind, and its text.
 */
function clickedPlace( clientId ) {
	const place = lastPlace[ clientId ];
	const root = canvasDocument().querySelector(
		`[data-block="${ clientId }"]`
	);
	const found =
		place && root && root.querySelectorAll( place.tag )[ place.index ];
	return found ? { ...place, text: found.textContent } : null;
}

/**
 * Where a paragraph's inner HTML starts and ends in the block's HTML.
 *
 * @param {string} html  Block HTML.
 * @param {Object} place From clickedPlace().
 * @return {Array<number>|null} [start, end], or null when the HTML there is not the text that was clicked.
 */
export function placeRange( html, place ) {
	if ( ! place ) {
		return null;
	}
	const open = new RegExp( `<${ place.tag }(?=[\\s>])[^>]*>`, 'gi' );
	let m;
	for ( let i = 0; i <= place.index; i++ ) {
		m = open.exec( html );
		if ( ! m ) {
			return null;
		}
	}
	const start = m.index + m[ 0 ].length;
	const end = html.toLowerCase().indexOf( `</${ place.tag }>`, start );
	if ( end === -1 ) {
		return null;
	}
	const plain = ( t ) => t.replace( /[\s\u00a0]+/g, '' );
	const inner = decodeEntities(
		html.slice( start, end ).replace( /<!--[\s\S]*?-->|<[^>]*>/g, '' )
	);
	return plain( inner ) === plain( place.text ) ? [ start, end ] : null;
}

/**
 * Put links into a Classic block's HTML without rewriting the rest of it.
 *
 * Each link goes on words the writer already used: in the clicked paragraph
 * first, then anywhere in the block. When no words match, the title goes at the
 * end of the clicked paragraph. With no paragraph clicked it is not added at
 * all: it used to land at the bottom of the post, out of sight, while the panel
 * said "Link added" (QA 26 Dec 2026).
 *
 * @param {string} html        Block HTML.
 * @param {Array}  suggestions Suggestions to insert, in order.
 * @param {Object} place       From clickedPlace(), or null.
 * @return {{html:string, anchors:Array<{suggestion:Object,text:string,placed:boolean}>}} The new HTML and the links that found a place.
 */
export function placeInFreeform( html, suggestions, place ) {
	let out = String( html || '' );
	let spot = place;
	const anchors = [];
	suggestions.forEach( ( suggestion ) => {
		const range = placeRange( out, spot );
		if ( range ) {
			const [ start, end ] = range;
			const near = linkFirstWords( out.slice( start, end ), suggestion );
			if ( near ) {
				out = out.slice( 0, start ) + near.html + out.slice( end );
				anchors.push( { suggestion, text: near.text, placed: true } );
				return;
			}
		}
		const any = linkFirstWords( out, suggestion );
		if ( any ) {
			out = any.html;
			anchors.push( { suggestion, text: any.text, placed: true } );
			return;
		}
		if ( ! range ) {
			return;
		}
		const text = readableTitle( suggestion.title );
		const end = range[ 1 ];
		const gap = /(\s|&nbsp;)$/.test( out.slice( 0, end ) ) ? '' : ' ';
		out =
			out.slice( 0, end ) +
			gap +
			anchorHtml( suggestion ) +
			out.slice( end );
		spot = { ...spot, text: spot.text + text };
		anchors.push( { suggestion, text, placed: false } );
	} );
	return { html: out, anchors };
}

/**
 * Scroll to a link just added and mark it for a moment, so the writer sees where it went.
 *
 * @param {string} clientId The block's client ID.
 * @param {string} url      The link's address.
 */
function showLink( clientId, url ) {
	setTimeout( () => {
		const root = canvasDocument().querySelector(
			`[data-block="${ clientId }"]`
		);
		const link =
			root &&
			[ ...root.querySelectorAll( 'a.jnk-linkweave-suggested' ) ].find(
				( a ) => a.getAttribute( 'href' ) === url
			);
		if ( ! link ) {
			return;
		}
		link.scrollIntoView( { block: 'center', behavior: 'smooth' } );
		link.style.outline = '2px solid #0f766e';
		link.style.outlineOffset = '2px';
		setTimeout( () => {
			link.style.outline = '';
			link.style.outlineOffset = '';
		}, 2500 );
	}, 150 );
}

/**
 * Insert links into a Classic (core/freeform) block.
 *
 * That block holds a whole document of raw HTML rather than a single rich-text
 * field, so round-tripping it through create()/toHTMLString() rewrites the
 * markup of the entire post — that is what used to duplicate people's content.
 * With the block's own TinyMCE on the page the link goes at its caret;
 * otherwise see placeInFreeform().
 *
 * @param {Object}   block       The Classic block.
 * @param {Array}    suggestions Suggestions to insert, in order.
 * @param {Function} update      updateBlockAttributes from the block editor.
 * @return {Array<{suggestion:Object,text:string}>} The links added; one that found no place is left out.
 */
export function insertIntoFreeform( block, suggestions, update ) {
	const { clientId } = block;
	const editor = window.tinymce && window.tinymce.get( 'editor-' + clientId );
	if ( editor ) {
		suggestions.forEach( ( suggestion ) => {
			editor.insertContent( ' ' + anchorHtml( suggestion ) );
		} );
		editor.fire( 'change' );
		return suggestions.map( ( suggestion ) => ( {
			suggestion,
			text: readableTitle( suggestion.title ),
		} ) );
	}
	const placed = placeInFreeform(
		contentHtml( block ),
		suggestions,
		clickedPlace( clientId )
	);
	if ( placed.anchors.length ) {
		update( clientId, { content: placed.html } );
		showLink( clientId, placed.anchors[ 0 ].suggestion.url );
	}
	return placed.anchors;
}

/**
 * The block a link goes into: the selected one, or the Classic block that is
 * the whole post, which needs no click to be the only choice.
 *
 * @param {Function} select The data registry's select.
 * @return {Object|null} The block.
 */
export function targetBlock( select ) {
	const store = select( 'core/block-editor' );
	const selected = store.getSelectedBlock();
	if ( selected ) {
		return selected;
	}
	const blocks = store.getBlocks();
	return blocks.length === 1 && blocks[ 0 ].name === 'core/freeform'
		? blocks[ 0 ]
		: null;
}
