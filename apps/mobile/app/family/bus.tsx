import { Linking, View } from 'react-native';
import { Detail } from '@/components/detail';
import { Button, Card, Empty, Loading, Row, T } from '@/components/ui';
import { useFamily } from '@/lib/family';
import { useGet } from '@/lib/hooks';
import { C } from '@/lib/theme';

interface Bus { stop: string; pickupTime: string | null; route: string; vehicle: string | null; driver: string | null; driverPhone: string | null; location: { lat: number; lng: number; at: string } | null; distanceMetres: number | null }

export default function BusScreen() {
  const { child } = useFamily();
  const b = useGet<Bus | null>(child ? `/api/transport/my-bus/${child.student.id}` : null, { refetchInterval: 20_000 });
  return (
    <Detail title="School bus" subtitle={child?.student.name} onRefresh={b.refetch} refreshing={b.isRefetching}>
      {b.isLoading ? <Loading /> : !b.data ? <Empty text="Your child does not use school transport." /> : (
        <>
          <Card>
            <T muted size={13}>{b.data.route}</T>
            <T size={20} weight="700" style={{ marginTop: 4 }}>{b.data.stop}</T>
            <T muted>Pickup {b.data.pickupTime?.slice(0, 5) ?? '—'}</T>
          </Card>
          <Card>
            <T muted size={13}>Bus location</T>
            {b.data.location ? (
              <>
                <T size={20} weight="700" style={{ marginTop: 4, color: (b.data.distanceMetres ?? 99999) < 1500 ? C.ok : C.ink }}>
                  {b.data.distanceMetres === null ? 'On the way' : b.data.distanceMetres < 1000 ? `${b.data.distanceMetres} m from your stop` : `${(b.data.distanceMetres / 1000).toFixed(1)} km from your stop`}
                </T>
                <T muted size={13}>Updated {new Date(b.data.location.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</T>
                <Button small variant="secondary" title="Open in Maps" style={{ marginTop: 10 }} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${b.data!.location!.lat},${b.data!.location!.lng}`)} />
              </>
            ) : <T style={{ marginTop: 4 }}>No live location right now.</T>}
          </Card>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <View><T weight="600">{b.data.driver ?? 'Driver'}</T><T muted size={13}>{b.data.vehicle}</T></View>
              {b.data.driverPhone && <Button small variant="secondary" title="Call" onPress={() => Linking.openURL(`tel:${b.data!.driverPhone}`)} />}
            </Row>
          </Card>
          <T muted size={13}>You get a notification when the bus is about 1 km from your stop.</T>
        </>
      )}
    </Detail>
  );
}
