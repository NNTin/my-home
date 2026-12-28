import { ShaderChunk } from 'three';

export const CONTACT_RADIUS = -1;

export const SUN_DIAMETER_DEGREES = 0.53;
export const CONTACT_PENUMBRA = Math.tan(((SUN_DIAMETER_DEGREES / 2) * Math.PI) / 180);

export const CONTACT_SAMPLES = { blockers: 16, filter: 16, lamp: 12 } as const;
export const CONTACT_RADII = { least: 0.75, most: 16 } as const;
export const CONTACT_MAX_SLOPE = 16;

const DIRECTIONAL_CALL = 'getShadow( directionalShadowMap[ i ], ';
const CONTACT_CALL = 'contactShadow( directionalShadowMatrix[ i ], directionalShadowMap[ i ], ';
const POINT_BASIC = 'float getPointShadow( samplerCube shadowMap, ';
const POINT_HARD = 'float hardPointShadow( samplerCube shadowMap, ';

const float = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

const CONTACT_GLSL = `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_BASIC )

	#define CONTACT_PENUMBRA ${float(CONTACT_PENUMBRA)}
	#define CONTACT_MIN_RADIUS ${float(CONTACT_RADII.least)}
	#define CONTACT_MAX_RADIUS ${float(CONTACT_RADII.most)}
	#define CONTACT_MAX_SLOPE ${float(CONTACT_MAX_SLOPE)}
	#define CONTACT_BLOCKER_SAMPLES ${CONTACT_SAMPLES.blockers}
	#define CONTACT_FILTER_SAMPLES ${CONTACT_SAMPLES.filter}
	#define CONTACT_LAMP_SAMPLES ${CONTACT_SAMPLES.lamp}

	float contactNoise( vec2 position ) {

		return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );

	}

	vec2 contactDisk( int index, int count, float phi ) {

		float r = sqrt( ( float( index ) + 0.5 ) / float( count ) );
		float theta = float( index ) * 2.399963229728653 + phi;
		return vec2( cos( theta ), sin( theta ) ) * r;

	}

	#if NUM_DIR_LIGHT_SHADOWS > 0 && ! defined( USE_REVERSED_DEPTH_BUFFER )

		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];

		float receiverDepth( vec3 receiver, vec2 slope, vec2 at ) {

			return receiver.z + dot( slope, at - receiver.xy );

		}

		float litTexels( sampler2D map, vec2 size, vec3 receiver, vec2 slope, vec2 at ) {

			vec2 texel = 1.0 / size;
			vec2 st = at * size - 0.5;
			vec2 cell = floor( st );
			vec2 f = st - cell;
			vec2 c00 = ( cell + 0.5 ) * texel;
			vec2 c10 = c00 + vec2( texel.x, 0.0 );
			vec2 c01 = c00 + vec2( 0.0, texel.y );
			vec2 c11 = c00 + texel;
			float a = step( receiverDepth( receiver, slope, c00 ), texture2D( map, c00 ).r );
			float b = step( receiverDepth( receiver, slope, c10 ), texture2D( map, c10 ).r );
			float c = step( receiverDepth( receiver, slope, c01 ), texture2D( map, c01 ).r );
			float d = step( receiverDepth( receiver, slope, c11 ), texture2D( map, c11 ).r );
			return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );

		}

		float contactShadow( mat4 shadowMatrix, sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

			shadowCoord.xyz /= shadowCoord.w;
			shadowCoord.z += shadowBias;

			vec3 dx = dFdx( shadowCoord.xyz );
			vec3 dy = dFdy( shadowCoord.xyz );
			float det = dx.x * dy.y - dx.y * dy.x;
			vec2 slope = abs( det ) > 1e-20 ? vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det : vec2( 0.0 );

			vec3 metresPerUnit = 1.0 / vec3(
				length( vec3( shadowMatrix[ 0 ].x, shadowMatrix[ 1 ].x, shadowMatrix[ 2 ].x ) ),
				length( vec3( shadowMatrix[ 0 ].y, shadowMatrix[ 1 ].y, shadowMatrix[ 2 ].y ) ),
				length( vec3( shadowMatrix[ 0 ].z, shadowMatrix[ 1 ].z, shadowMatrix[ 2 ].z ) )
			);
			float steep = length( slope * metresPerUnit.z / metresPerUnit.xy );
			if ( steep > CONTACT_MAX_SLOPE ) slope *= CONTACT_MAX_SLOPE / steep;

			float shadow = 1.0;
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;

			if ( inFrustum && shadowCoord.z <= 1.0 ) {

				vec2 texel = 1.0 / shadowMapSize;
				float phi = contactNoise( gl_FragCoord.xy ) * PI2;

				if ( shadowRadius >= 0.0 ) {

					vec2 radius = shadowRadius * texel;
					shadow = 0.0;
					for ( int i = 0; i < 5; i ++ ) {

						shadow += litTexels( shadowMap, shadowMapSize, shadowCoord.xyz, slope, shadowCoord.xy + contactDisk( i, 5, phi ) * radius );

					}
					shadow *= 0.2;

				} else {

					vec2 least = CONTACT_MIN_RADIUS * texel;
					vec2 most = CONTACT_MAX_RADIUS * texel;

					vec2 blockerReach = clamp( shadowCoord.z * metresPerUnit.z * CONTACT_PENUMBRA / metresPerUnit.xy, least, most );
					float blockers = 0.0;
					float depths = 0.0;
					for ( int i = 0; i < CONTACT_BLOCKER_SAMPLES; i ++ ) {

						vec2 at = shadowCoord.xy + contactDisk( i, CONTACT_BLOCKER_SAMPLES, phi ) * blockerReach;
						vec2 centre = ( floor( at * shadowMapSize ) + 0.5 ) * texel;
						float depth = texture2D( shadowMap, centre ).r;
						if ( depth < receiverDepth( shadowCoord.xyz, slope, centre ) ) {

							blockers += 1.0;
							depths += depth;

						}

					}

					if ( blockers == float( CONTACT_BLOCKER_SAMPLES ) ) {

						shadow = 0.0;

					} else if ( blockers > 0.0 ) {

						float gap = max( shadowCoord.z - depths / blockers, 0.0 ) * metresPerUnit.z;
						vec2 radius = clamp( gap * CONTACT_PENUMBRA / metresPerUnit.xy, least, most );
						shadow = 0.0;
						for ( int i = 0; i < CONTACT_FILTER_SAMPLES; i ++ ) {

							shadow += litTexels( shadowMap, shadowMapSize, shadowCoord.xyz, slope, shadowCoord.xy + contactDisk( i, CONTACT_FILTER_SAMPLES, phi ) * radius );

						}
						shadow /= float( CONTACT_FILTER_SAMPLES );

					}

				}

			}

			return mix( 1.0, shadow, shadowIntensity );

		}

	#endif

	#if NUM_POINT_LIGHT_SHADOWS > 0

		float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {

			float shadow = 1.0;
			vec3 lightToPosition = shadowCoord.xyz;
			vec3 absVec = abs( lightToPosition );
			float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );

			if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {

				float lightDistance = length( lightToPosition );
				float depthRange = shadowCameraFar - shadowCameraNear;
				vec3 bd3D = normalize( lightToPosition );
				vec3 absDir = abs( bd3D );
				vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
				tangent = normalize( cross( bd3D, tangent ) );
				vec3 bitangent = cross( bd3D, tangent );
				float spread = ( shadowRadius + 2.0 ) / shadowMapSize.x;
				float phi = contactNoise( gl_FragCoord.xy ) * PI2;

				shadow = 0.0;
				for ( int i = 0; i < CONTACT_LAMP_SAMPLES; i ++ ) {

					vec2 offset = contactDisk( i, CONTACT_LAMP_SAMPLES, phi );
					vec3 direction = bd3D + ( tangent * offset.x + bitangent * offset.y ) * spread;
					vec3 absDirection = abs( direction );
					float z = lightDistance * max( max( absDirection.x, absDirection.y ), absDirection.z );
					float dp = ( shadowCameraFar * ( z - shadowCameraNear ) ) / ( z * depthRange ) + shadowBias;
					float depth = textureCube( shadowMap, direction ).r;

					#ifdef USE_REVERSED_DEPTH_BUFFER

						depth = 1.0 - depth;

					#endif

					shadow += step( dp, depth );

				}
				shadow /= float( CONTACT_LAMP_SAMPLES );

			}

			return mix( 1.0, shadow, shadowIntensity );

		}

	#endif

#endif
`;

export interface ShadowChunks {
  shadowmap_pars_fragment: string;
  lights_fragment_begin: string;
}

function once(text: string, anchor: string, chunk: string): void {
  const at = text.indexOf(anchor);
  if (at < 0 || text.indexOf(anchor, at + 1) >= 0)
    throw new Error(`three's ${chunk} no longer holds one "${anchor.trim()}"`);
}

export function contactChunks(chunks: ShadowChunks): ShadowChunks {
  if (chunks.shadowmap_pars_fragment.includes(POINT_HARD)) return chunks;
  once(chunks.shadowmap_pars_fragment, POINT_BASIC, 'shadowmap_pars_fragment');
  once(chunks.lights_fragment_begin, DIRECTIONAL_CALL, 'lights_fragment_begin');
  const lines = chunks.lights_fragment_begin
    .split('\n')
    .flatMap((line) =>
      line.includes(DIRECTIONAL_CALL)
        ? [
            '\t\t#if defined( SHADOWMAP_TYPE_BASIC ) && ! defined( USE_REVERSED_DEPTH_BUFFER )',
            line.replace(DIRECTIONAL_CALL, CONTACT_CALL),
            '\t\t#else',
            line,
            '\t\t#endif',
          ]
        : [line],
    );
  return {
    shadowmap_pars_fragment:
      chunks.shadowmap_pars_fragment.replace(POINT_BASIC, POINT_HARD) + CONTACT_GLSL,
    lights_fragment_begin: lines.join('\n'),
  };
}

export function installContactChunks(): void {
  const patched = contactChunks(ShaderChunk);
  ShaderChunk.shadowmap_pars_fragment = patched.shadowmap_pars_fragment;
  ShaderChunk.lights_fragment_begin = patched.lights_fragment_begin;
}
