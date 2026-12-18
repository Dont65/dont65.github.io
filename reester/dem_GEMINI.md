### ---ISP---

```bash
hostnamectl set-hostname isp
mkdir /etc/net/ifaces/enp6s{19,20,21}
echo -e "TYPE=eth\nBOOTPROTO=dhcp" > /etc/net/ifaces/enp6s19/options
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp6s20/options
echo "172.16.1.1/28" > /etc/net/ifaces/enp6s20/ipv4address
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp6s21/options
echo "172.16.2.1/28" > /etc/net/ifaces/enp6s21/ipv4address
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
sed -i "s/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g" /etc/sysctl.conf
systemctl restart network
apt-get update && apt-get install -y iptables
iptables -t nat -A POSTROUTING -s 172.16.1.0/28 -o enp6s19 -j MASQUERADE
iptables -t nat -A POSTROUTING -s 172.16.2.0/28 -o enp6s19 -j MASQUERADE
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables

# Проверки ISP
sysctl net.ipv4.ip_forward
ip -br a
ip r
iptables -t nat -L POSTROUTING -n -v
```

### ---hq-rtr--- (ВКЛЮЧИТЬ ВЛАН ТЕГИ!!!)

```bash
hostnamectl set-hostname hq-rtr.au-team.irpo
mkdir /etc/net/ifaces/enp6s{20,22}
mkdir /etc/net/ifaces/gre1
echo -e "TYPE=iptun\nTUNTYPE=gre\nTUNLOCAL=172.16.1.2\nTUNREMOTE=172.16.2.2\nTUNOPTIONS='ttl 64'\nHOST=enp6s20" > /etc/net/ifaces/gre1/options
echo "10.10.10.1/30" > /etc/net/ifaces/gre1/ipv4address
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp6s20/options
echo "172.16.1.2/28" > /etc/net/ifaces/enp6s20/ipv4address
echo "default via 172.16.1.1" > /etc/net/ifaces/enp6s20/ipv4route
echo -e "TYPE=eth" > /etc/net/ifaces/enp6s22/options
mkdir /etc/net/ifaces/enp6s22.{100,200,999}
echo -e "TYPE=vlan\nHOST=enp6s22\nVID=100" > /etc/net/ifaces/enp6s22.100/options
echo -e "TYPE=vlan\nHOST=enp6s22\nVID=200" > /etc/net/ifaces/enp6s22.200/options
echo -e "TYPE=vlan\nHOST=enp6s22\nVID=999" > /etc/net/ifaces/enp6s22.999/options
echo "192.168.10.1/27" > /etc/net/ifaces/enp6s22.100/ipv4address
echo "192.168.20.1/28" > /etc/net/ifaces/enp6s22.200/ipv4address
echo "192.168.99.1/29" > /etc/net/ifaces/enp6s22.999/ipv4address
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
sed -i "s/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g" /etc/sysctl.conf
systemctl restart network
apt-get update && apt-get install -y iptables
iptables -t nat -A POSTROUTING -o enp6s20 -j MASQUERADE
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables
useradd net_admin
echo "net_admin:P@ssw0rd" | chpasswd
usermod -aG wheel net_admin
echo "net_admin ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/net_admin
apt-get install -y frr
sed -i "s/ospfd=no/ospfd=yes/g" /etc/frr/daemons
systemctl enable --now frr
vtysh
configure terminal
route ospf
passive-interface default
network 10.10.10.0/30 area 0
network 192.168.10.0/27 area 0
network 192.168.20.0/28 area 0
network 192.168.99.0/29 area 0
exit
interface gre1
no ip ospf passive
ip ospf authentication message-digest
ip ospf message-digest-key 1 md5 P@ssw0rd
end
wr mem
exit
apt-get install -y dhcp-server
sed -i "s/DHCPDARGS=/DHCPDARGS='enp6s22.200'/g" /etc/sysconfig/dhcpd
echo -e 'option domain-name "au-team.irpo";\noption domain-name-servers 192.168.10.2;\ndefault-lease-time 6000;\nmax-lease-time 72000;\nauthoritative;\nsubnet 192.168.20.0 netmask 255.255.255.240 {\n range 192.168.20.2 192.168.20.6;\n option routers 192.168.20.1;\n}' > /etc/dhcp/dhcpd.conf
systemctl enable --now dhcpd

# Проверки hq-rtr
ip -br a
ip r
vtysh -c "show ip ospf neighbor"
vtysh -c "show ip route ospf"
ping -c 2 10.10.10.2
systemctl status --no-pager dhcpd
```

### ---hq-srv--- (100)

```bash
hostnamectl set-hostname hq-srv.au-team.irpo
mkdir /etc/net/ifaces/enp6s22
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp6s22/options
echo "192.168.10.2/27" > /etc/net/ifaces/enp6s22/ipv4address
echo "default via 192.168.10.1" > /etc/net/ifaces/enp6s22/ipv4route
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
systemctl restart network
apt-get update
useradd sshuser -u 1010
echo "sshuser:P@ssw0rd" | chpasswd
usermod -aG wheel sshuser
echo "sshuser ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/sshuser
echo -e "Port 2026\nAllowUsers sshuser\nMaxAuthTries 2\nBanner /etc/openssh/banner" >> /etc/openssh/sshd_config
echo "Authorized access only" > /etc/openssh/banner
systemctl restart sshd
apt-get install -y dnsmasq
echo -e "no-hosts\nserver=77.88.8.8\ncache-size=1000\nall-servers\nno-negcache\ninterface=*\nhost-record=hq-rtr.au-team.irpo,192.168.10.1\nhost-record=hq-rtr.au-team.irpo,192.168.20.1\nhost-record=hq-rtr.au-team.irpo,192.168.99.1\nhost-record=hq-srv.au-team.irpo,192.168.10.2\nhost-record=hq-cli.au-team.irpo,192.168.20.2\naddress=/br-rtr.au-team.irpo/192.168.1.1\naddress=/br-srv.au-team.irpo/192.168.2.2\naddress=/docker.au-team.irpo/172.16.1.1\naddress=/web.au-team.irpo/172.16.2.1" > /etc/dnsmasq.conf
systemctl enable --now dnsmasq.service

# Проверки hq-srv
ip -br a
ip r
ss -tlnp | grep -E '2026|53'
host hq-srv.au-team.irpo 127.0.0.1
host br-rtr.au-team.irpo 127.0.0.1
```

### ---hq-cli--- (200)

```bash
hostnamectl set-hostname hq-cli.au-team.irpo
mkdir /etc/net/ifaces/enp6s22
echo -e "TYPE=eth\nBOOTPROTO=dhcp" > /etc/net/ifaces/enp6s22/options
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
systemctl restart network
apt-get update

# Проверки hq-cli
ip -br a
ip r
cat /etc/resolv.conf
ping -c 2 192.168.10.2
```

### ---br-rtr---

```bash
hostnamectl set-hostname br-rtr.au-team.irpo
mkdir /etc/net/ifaces/enp6s21
mkdir /etc/net/ifaces/enp7s2
mkdir /etc/net/ifaces/gre1
echo -e "TYPE=iptun\nTUNTYPE=gre\nTUNLOCAL=172.16.2.2\nTUNREMOTE=172.16.1.2\nTUNOPTIONS='ttl 64'\nHOST=enp6s21" > /etc/net/ifaces/gre1/options
echo "10.10.10.2/30" > /etc/net/ifaces/gre1/ipv4address
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp6s21/options
echo "172.16.2.2/28" > /etc/net/ifaces/enp6s21/ipv4address
echo "default via 172.16.2.1" > /etc/net/ifaces/enp6s21/ipv4route
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp7s2/options
echo "192.168.1.1/28" > /etc/net/ifaces/enp7s2/ipv4address
rm -f /etc/net/ifaces/enp7s2/ipv4route
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
sed -i "s/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g" /etc/sysctl.conf
systemctl restart network
apt-get update && apt-get install -y iptables
iptables -t nat -A POSTROUTING -o enp6s21 -j MASQUERADE
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables
useradd net_admin
echo "net_admin:P@ssw0rd" | chpasswd
usermod -aG wheel net_admin
echo "net_admin ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/net_admin
apt-get install -y frr
sed -i "s/ospfd=no/ospfd=yes/g" /etc/frr/daemons
systemctl enable --now frr
vtysh
configure terminal
route ospf
passive-interface default
network 10.10.10.0/30 area 0
network 192.168.1.0/28 area 0
exit
interface gre1
no ip ospf passive
ip ospf authentication message-digest
ip ospf message-digest-key 1 md5 P@ssw0rd
end
wr mem
exit

# Проверки br-rtr
sysctl net.ipv4.ip_forward
ip -br a
ip r
vtysh -c "show ip ospf neighbor"
ping -c 2 10.10.10.1
ping -c 2 192.168.1.2
```

### ---br-fw---

```bash
hostnamectl set-hostname br-fw.au-team.irpo
mkdir /etc/net/ifaces/enp7s{2,3}
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp7s2/options
echo "192.168.1.2/28" > /etc/net/ifaces/enp7s2/ipv4address
echo "default via 192.168.1.1" > /etc/net/ifaces/enp7s2/ipv4route
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp7s3/options
echo "192.168.2.1/28" > /etc/net/ifaces/enp7s3/ipv4address
rm -f /etc/net/ifaces/enp7s3/ipv4route
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
sed -i "s/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g" /etc/sysctl.conf
systemctl restart network
apt-get update && apt-get install -y iptables
iptables -t nat -A POSTROUTING -o enp7s2 -j MASQUERADE
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables
apt-get install -y frr
sed -i "s/ospfd=no/ospfd=yes/g" /etc/frr/daemons
systemctl enable --now frr
vtysh
configure terminal
route ospf
passive-interface default
network 192.168.2.0/28 area 0
network 192.168.1.0/28 area 0
exit
interface enp7s2
no ip ospf passive
end
wr mem
exit

# Проверки br-fw
sysctl net.ipv4.ip_forward
ip -br a
ip r
vtysh -c "show ip ospf neighbor"
ping -c 2 192.168.1.1
ping -c 2 192.168.2.2
```

### ---br-srv---

```bash
hostnamectl set-hostname br-srv.au-team.irpo
mkdir /etc/net/ifaces/enp7s3
echo -e "TYPE=eth\nBOOTPROTO=static" > /etc/net/ifaces/enp7s3/options
echo "192.168.2.2/28" > /etc/net/ifaces/enp7s3/ipv4address
echo "default via 192.168.2.1" > /etc/net/ifaces/enp7s3/ipv4route
echo -e "nameserver 77.88.8.8\nnameserver 8.8.8.8" > /etc/resolv.conf
systemctl restart network
apt-get update
useradd sshuser -u 1010
echo "sshuser:P@ssw0rd" | chpasswd
usermod -aG wheel sshuser
echo "sshuser ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/sshuser
echo -e "Port 2026\nAllowUsers sshuser\nMaxAuthTries 2\nBanner /etc/openssh/banner" >> /etc/openssh/sshd_config
echo "Authorized access only" > /etc/openssh/banner
systemctl restart sshd

# Проверки br-srv
ip -br a
ip r
ss -tlnp | grep 2026
ping -c 2 192.168.2.1
ping -c 2 192.168.1.1
```
